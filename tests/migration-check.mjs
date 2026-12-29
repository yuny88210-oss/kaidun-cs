// Verifies that a pre-rename state file (stored under `cases`) still loads
// after the workspace was renamed to conversations.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import assert from 'node:assert/strict';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kaidun-migration-'));
process.env.KAIDUN_CS_DATA_DIR = dir;
const legacy = {
  settings: { storeName: 'Kaidun Support', handlingDays: 2 },
  cases: [
    {
      id: 'CS-1001',
      subject: 'Legacy case',
      buyerName: 'Legacy Buyer',
      channel: 'email',
      type: 'other',
      priority: 'medium',
      status: 'open',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      messages: [{ id: 'm1', role: 'buyer', text: 'Hello', at: '2026-01-01T00:00:00.000Z' }],
    },
  ],
  orders: [],
  templates: [],
  knowledge: [],
};
await fs.writeFile(path.join(dir, 'state.json'), JSON.stringify(legacy), 'utf8');

const { apply } = await import('../index.js');
let route = null;
const ctx = {
  effect(fn) { fn(); },
  inject(_names, cb) { cb({ webServer: { register(r) { route = r; return () => {}; } }, effect(fn) { fn(); } }); },
  get() { return undefined; },
  tools: { register() { return () => {}; } },
  logger: { info() {}, warn() {}, error() {} },
};
apply(ctx, {});

const server = http.createServer((req, res) => route.handler(req, res));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}${route.path}`;
const stateRes = await fetch(`${base}/state`);
const stateJson = await stateRes.json();
assert.equal(stateRes.status, 200);
assert.ok(Array.isArray(stateJson.data.conversations), 'state should expose conversations');
assert.equal(stateJson.data.conversations.length, 1);
assert.equal(stateJson.data.conversations[0].id, 'CS-1001');
assert.equal(stateJson.data.conversations[0].subject, 'Legacy case');

const replyRes = await fetch(`${base}/action`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ action: 'conversation.reply', payload: { conversationId: 'CS-1001', text: 'Thanks for reaching out.', close: true } }),
});
const replyJson = await replyRes.json();
assert.equal(replyRes.status, 200, JSON.stringify(replyJson));
assert.equal(replyJson.result.id, 'CS-1001');
assert.equal(replyJson.result.status, 'closed');

const saved = JSON.parse(await fs.readFile(path.join(dir, 'state.json'), 'utf8'));
assert.ok(Array.isArray(saved.conversations));
assert.equal(saved.conversations[0].status, 'closed');
assert.equal(saved.cases, undefined);
server.close();
await fs.rm(dir, { recursive: true, force: true });
console.log('migration-check OK');
