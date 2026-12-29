import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, ensureDirs } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import { openDatabase, TeamStore } from '../src/store.js';
import { createApp } from '../src/app.js';
import { runBackup } from '../src/backup.js';

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=';

async function startHarness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaidun-team-test-'));
  const config = loadConfig({}, {
    root, host: '127.0.0.1', port: 0, bootstrapToken: 'test-bootstrap-token',
    teamName: 'Test Team', backupTime: '02:30',
  });
  ensureDirs(config);
  const logger = createLogger(config.logDir, { quiet: process.env.KAIDUN_TEST_QUIET === '1' });
  const db = openDatabase(config.dbFile);
  const store = new TeamStore(db, config);
  store.ensureTeam('Test Team');
  const { server, hub } = createApp({ store, config, logger });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const request = async (method, urlPath, body, token) => {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetch(`${base}${urlPath}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.arrayBuffer();
    return { status: res.status, data, headers: res.headers };
  };
  const close = async () => {
    hub.closeAll();
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  };
  return { root, config, logger, db, store, server, base, request, close };
}

test('Kaidun team server', async t => {
  const h = await startHarness();
  t.after(async () => { await h.close(); });
  let adminToken = '';
  let agentToken = '';
  let agentId = '';
  let conversationId = '';

  await t.test('public health and uninitialized status', async () => {
    const health = await h.request('GET', '/healthz');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    const status = await h.request('GET', '/auth/status');
    assert.equal(status.status, 200);
    assert.equal(status.data.initialized, false);
  });

  await t.test('protected routes require login', async () => {
    const res = await h.request('GET', '/snapshot');
    assert.equal(res.status, 401);
    assert.equal(res.data.error.code, 'UNAUTHENTICATED');
  });

  await t.test('bootstrap rejects wrong token and accepts the configured token', async () => {
    const bad = await h.request('POST', '/auth/bootstrap', { token: 'nope', name: 'Admin', login: 'admin', password: 'password123' });
    assert.equal(bad.status, 403);
    const good = await h.request('POST', '/auth/bootstrap', { token: 'test-bootstrap-token', name: 'Admin', login: 'admin', password: 'password123' });
    assert.equal(good.status, 200);
    assert.equal(good.data.member.role, 'admin');
    assert.ok(good.data.token);
    adminToken = good.data.token;
    const again = await h.request('POST', '/auth/bootstrap', { token: 'test-bootstrap-token', name: 'Admin2', login: 'admin2', password: 'password123' });
    assert.equal(again.status, 409);
  });

  await t.test('admin creates a conversation with a buyer message and an image', async () => {
    const created = await h.request('POST', '/conversations', {
      subject: '',
      message: 'My package never arrived and the tracking has not updated.',
      images: [{ name: 'shot.png', mediaType: 'image/png', data: PNG_BASE64 }],
      buyerName: 'Emily',
      channel: 'amazon',
    }, adminToken);
    assert.equal(created.status, 200);
    const conv = created.data.conversation;
    conversationId = conv.id;
    assert.match(conv.id, /^CS-\d+$/);
    assert.equal(conv.messages.length, 1);
    assert.equal(conv.messages[0].role, 'buyer');
    assert.equal(conv.messages[0].images.length, 1);
    assert.equal(conv.messages[0].images[0].mediaType, 'image/png');
    assert.equal(conv.messages[0].images[0].name, 'shot.png');
    assert.match(conv.messages[0].images[0].id, /^att-/);
    const imageId = conv.messages[0].images[0].id;
    const img = await h.request('GET', `/attachments/${imageId}`, undefined, adminToken);
    assert.equal(img.status, 200);
    assert.ok(img.data.byteLength > 0);
    assert.equal((await h.request('GET', `/attachments/${imageId}`)).status, 401);
  });

  await t.test('follow-up messages, notes and replies with optimistic version checks', async () => {
    const added = await h.request('POST', `/conversations/${conversationId}/messages`, { text: 'Second buyer message. Please refund.' }, adminToken);
    assert.equal(added.status, 200);
    assert.equal(added.data.message.role, 'buyer');
    const version = added.data.conversation.version;

    const note = await h.request('POST', `/conversations/${conversationId}/notes`, { note: '买家要求退款，按破损退款流程处理。' }, adminToken);
    assert.equal(note.status, 200);
    assert.equal(note.data.conversation.messages[1].sellerNote.text, '买家要求退款，按破损退款流程处理。');

    const reply = await h.request('POST', `/conversations/${conversationId}/reply`, {
      text: 'Dear Emily, we are sorry...', baseVersion: note.data.conversation.version,
      meta: { source: 'ai', generatedByModel: true, model: 'test-model' },
    }, adminToken);
    assert.equal(reply.status, 200);
    assert.equal(reply.data.message.role, 'seller');
    assert.equal(reply.data.message.meta.source, 'ai');
    assert.ok(reply.data.conversation.version > version);

    const stale = await h.request('POST', `/conversations/${conversationId}/reply`, { text: 'late reply', baseVersion: version }, adminToken);
    assert.equal(stale.status, 409);
    assert.equal(stale.data.error.code, 'CONFLICT');
    assert.equal(stale.data.error.details.conversation.id, conversationId);
  });

  await t.test('manual status is only changed explicitly; batch status and activity log work', async () => {
    const snap = await h.request('GET', '/snapshot', undefined, adminToken);
    assert.equal(snap.data.conversations[0].status, 'open');
    const updated = await h.request('POST', '/conversations/batch-status', { ids: [conversationId], status: 'pending' }, adminToken);
    assert.equal(updated.status, 200);
    assert.equal(updated.data.updated, 1);
    assert.equal(updated.data.conversations[0].status, 'pending');
    const activity = await h.request('GET', '/activity?limit=50', undefined, adminToken);
    assert.ok(activity.data.activity.some(item => item.action === 'status.changed'));
  });

  await t.test('invite, registration, RBAC and member self-service', async () => {
    const invite = await h.request('POST', '/invites', { role: 'agent', expiresInHours: 24 }, adminToken);
    assert.equal(invite.status, 200);
    assert.ok(invite.data.invite.code);
    const accepted = await h.request('POST', '/auth/invites/accept', { code: invite.data.invite.code, name: 'Bob Agent', login: 'bob', password: 'bobpassword1' });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.data.member.role, 'agent');
    agentToken = accepted.data.token;
    agentId = accepted.data.member.id;
    const reused = await h.request('POST', '/auth/invites/accept', { code: invite.data.invite.code, name: 'X', login: 'x', password: 'xpassword1' });
    assert.equal(reused.status, 409);

    const forbidden = await h.request('PUT', '/settings', { storeName: 'Hacked' }, agentToken);
    assert.equal(forbidden.status, 403);
    const allowed = await h.request('PATCH', `/conversations/${conversationId}`, { status: 'replied' }, agentToken);
    assert.equal(allowed.status, 200);
    assert.equal(allowed.data.conversation.status, 'replied');

    // agent may see own member list and claim/assign; cannot manage members
    const members = await h.request('GET', '/members', undefined, agentToken);
    assert.equal(members.status, 200);
    const denyMember = await h.request('POST', '/members', { name: 'X', login: 'x2', password: 'xpassword1', role: 'agent' }, agentToken);
    assert.equal(denyMember.status, 403);
    const claimed = await h.request('POST', `/conversations/${conversationId}/assign`, { claim: true }, agentToken);
    assert.equal(claimed.status, 200);
    assert.equal(claimed.data.conversation.assigneeId, agentId);
    const adminId = (await h.request('GET', '/auth/me', undefined, adminToken)).data.member.id;
    const assigned = await h.request('POST', `/conversations/${conversationId}/assign`, { assigneeId: adminId }, adminToken);
    assert.equal(assigned.data.conversation.assigneeId, adminId);
    const released = await h.request('POST', `/conversations/${conversationId}/assign`, { release: true }, adminToken);
    assert.equal(released.data.conversation.assigneeId, null);
  });

  await t.test('agent template edits require admin approval; published entries remain visible', async () => {
    const saved = await h.request('POST', '/templates', { name: '延迟模板', category: '物流', subject: 'Update', body: 'Dear customer' }, agentToken);
    assert.equal(saved.status, 200);
    assert.equal(saved.data.template.status, 'pending');
    const agentApprove = await h.request('POST', `/templates/${saved.data.template.id}/approve`, {}, agentToken);
    assert.equal(agentApprove.status, 403);
    const adminSnapshot = await h.request('GET', '/snapshot', undefined, adminToken);
    assert.ok(adminSnapshot.data.templates.some(item => item.id === saved.data.template.id && item.status === 'pending'));
    const agentSnapshot = await h.request('GET', '/snapshot', undefined, agentToken);
    assert.ok(agentSnapshot.data.templates.some(item => item.id === saved.data.template.id));
    const approved = await h.request('POST', `/templates/${saved.data.template.id}/approve`, {}, adminToken);
    assert.equal(approved.status, 200);
    assert.equal(approved.data.template.status, 'published');
  });

  await t.test('orders, settings, read state and per-member activity visibility', async () => {
    const order = await h.request('POST', '/import', {
      state: {
        orders: [{ id: '112-0000000-0000001', asin: 'B0TEST', sku: 'SKU-1', title: 'Test Product', buyerName: 'Buyer', buyerEmail: 'b@example.com', quantity: 1, price: 9.99, currency: 'USD', purchaseDate: '2026-12-01', shipByDate: '2026-12-03', carrier: '', trackingNumber: '', status: 'pending', note: '' }],
        conversations: [], templates: [], knowledge: [],
      },
    }, adminToken);
    assert.equal(order.status, 200);
    assert.equal(order.data.counts.orders, 1);
    assert.equal(order.data.counts.conversations, 0);
    const patched = await h.request('PATCH', '/orders/112-0000000-0000001', { carrier: 'USPS', trackingNumber: '9400', status: 'shipped' }, agentToken);
    assert.equal(patched.status, 200);
    assert.equal(patched.data.order.status, 'shipped');

    const savedSettings = await h.request('PUT', '/settings', { storeName: 'Kaidun US' }, adminToken);
    assert.equal(savedSettings.status, 200);
    assert.equal(savedSettings.data.settings.storeName, 'Kaidun US');

    const read = await h.request('POST', `/conversations/${conversationId}/read`, {}, agentToken);
    assert.equal(read.status, 200);
    const agentSnap = await h.request('GET', '/snapshot', undefined, agentToken);
    assert.equal(agentSnap.data.conversations[0].unreadCount, 0);

    const agentActivity = await h.request('GET', '/activity?limit=100', undefined, agentToken);
    assert.ok(agentActivity.data.activity.every(item => item.actorId === agentId));
    const adminActivity = await h.request('GET', '/activity?limit=100', undefined, adminToken);
    assert.ok(adminActivity.data.activity.some(item => item.actorId !== agentId));
  });

  await t.test('member disable revokes login and admin cannot disable last admin', async () => {
    const disabled = await h.request('POST', `/members/${agentId}/disable`, {}, adminToken);
    assert.equal(disabled.status, 200);
    assert.equal(disabled.data.member.status, 'disabled');
    const me = await h.request('GET', '/auth/me', undefined, agentToken);
    assert.equal(me.status, 401);
    const adminId = (await h.request('GET', '/auth/me', undefined, adminToken)).data.member.id;
    const lastAdmin = await h.request('POST', `/members/${adminId}/disable`, {}, adminToken);
    assert.equal(lastAdmin.status, 409);
    assert.equal(lastAdmin.data.error.code, 'LAST_ADMIN');
  });

  await t.test('import with local images and backup snapshot', async () => {
    const imported = await h.request('POST', '/import', {
      force: true,
      state: {
        settings: { storeName: 'Imported Store' },
        orders: [{ id: '113-0000000-0000002', asin: 'B0IMP', sku: 'SKU-2', title: 'Imported Product', buyerName: 'Buyer', buyerEmail: 'b@example.com', quantity: 1, price: 12.5, currency: 'USD', purchaseDate: '2026-12-02', shipByDate: '2026-12-04', carrier: 'UPS', trackingNumber: '1Z', status: 'shipped', note: 'note' }],
        templates: [{ id: 'TPL-9001', key: 'k', name: 'Imported Template', category: '物流', subject: 'S', body: 'B' }],
        knowledge: [{ id: 'KB-9001', title: 'Imported KB', category: '规则', keywords: ['import'], content: 'C' }],
        conversations: [
          { id: 'CS-9001', orderId: '113-0000000-0000002', buyerName: 'Buyer', buyerEmail: 'b@example.com', subject: 'Imported chat', channel: 'email', type: 'other', priority: 'medium', status: 'open', tags: ['x'], createdAt: '2026-12-02T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z', messages: [{ role: 'buyer', at: '2026-12-02T10:00:00.000Z', text: 'Hello', images: ['local-1.png'] }] },
        ],
        attachments: [{ id: 'local-1.png', name: 'local-1.png', mediaType: 'image/png', data: PNG_BASE64 }],
      },
    }, adminToken);
    assert.equal(imported.status, 200);
    assert.equal(imported.data.counts.conversations, 1);
    const conv = imported.data.snapshot.conversations.find(c => c.id === 'CS-9001');
    assert.ok(conv);
    assert.match(conv.messages[0].images[0].id, /^att-/);
    const kb = imported.data.snapshot.knowledge.find(item => item.id === 'KB-9001');
    assert.deepEqual(kb.keywords, ['import']);
    assert.equal(imported.data.snapshot.settings.storeName, 'Imported Store');

    const backup = runBackup({ config: h.config, db: h.db, logger: h.logger, now: new Date('2026-12-25T02:30:00') });
    assert.equal(backup.ok, true);
    assert.ok(fs.existsSync(path.join(backup.dir, 'team.db')));
    assert.ok(fs.existsSync(path.join(backup.dir, 'uploads')));
  });

  await t.test('logout invalidates the session', async () => {
    const meBefore = await h.request('GET', '/auth/me', undefined, adminToken);
    assert.equal(meBefore.status, 200);
    const out = await h.request('POST', '/auth/logout', {}, adminToken);
    assert.equal(out.status, 200);
    const meAfter = await h.request('GET', '/auth/me', undefined, adminToken);
    assert.equal(meAfter.status, 401);
  });
});
