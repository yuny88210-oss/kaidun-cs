import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { HttpError, CASE_STATUSES, PRIORITIES, CASE_TYPES } from './store.js';
import { sha256, timingSafeEqualText } from './security.js';

const MAX_BODY_BYTES = 30 * 1024 * 1024;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

function sendError(res, error) {
  if (error instanceof HttpError) {
    sendJson(res, error.status, { error: { code: error.code, message: error.message, ...(error.details !== undefined ? { details: error.details } : {}) } });
    return;
  }
  sendJson(res, 500, { error: { code: 'INTERNAL', message: 'Internal server error.' } });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let rejected = false;
    req.on('data', chunk => {
      if (rejected) return;
      total += chunk.length;
      if (total > limit) {
        rejected = true;
        reject(new HttpError(413, 'BODY_TOO_LARGE', 'Request body is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (rejected) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) { resolve({}); return; }
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new HttpError(400, 'BAD_JSON', 'Request body is not valid JSON.'));
      }
    });
    req.on('error', () => { if (!rejected) reject(new HttpError(400, 'BAD_REQUEST', 'Could not read request body.')); });
  });
}

function getToken(req, url) {
  const header = String(req.headers.authorization || '');
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  if (url && url.pathname === '/api/v1/events') {
    const token = url.searchParams.get('token');
    if (token) return token;
  }
  return '';
}

function requireAdmin(member) {
  if (!member || member.role !== 'admin') throw new HttpError(403, 'FORBIDDEN', 'Administrator permission is required.');
}

function createEventHub(store, logger) {
  const clients = new Set();
  const hub = {
    clients,
    publish(event) {
      const frame = `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
      for (const res of clients) {
        try { res.write(frame); } catch { clients.delete(res); }
      }
    },
    attach(res, lastEventId) {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      res.write(': connected\n\n');
      clients.add(res);
      if (lastEventId) {
        try {
          for (const event of store.eventsSince(lastEventId)) res.write(`id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        } catch { /* ignore replay errors */ }
      }
      const timer = setInterval(() => {
        try { res.write(': ping\n\n'); } catch { clearInterval(timer); clients.delete(res); }
      }, 25000);
      const cleanup = () => { clearInterval(timer); clients.delete(res); };
      res.on('close', cleanup);
      res.on('error', cleanup);
    },
    closeAll() {
      for (const res of clients) { try { res.end(); } catch { /* ignore */ } }
      clients.clear();
    },
  };
  if (logger) logger.debug?.('event hub ready');
  return hub;
}

function normalizeImagesInput(store, memberId, images) {
  const list = Array.isArray(images) ? images : [];
  const out = [];
  for (const item of list.slice(0, 6)) {
    if (typeof item === 'string' && item.trim()) { out.push(item.trim()); continue; }
    if (item && typeof item === 'object') {
      if (item.id && !item.data) { out.push(String(item.id)); continue; }
      if (item.data) {
        const saved = store.saveAttachment(memberId, { name: item.name || item.filename || 'image', mediaType: item.mediaType, data: item.data });
        out.push(saved.id);
      }
    }
  }
  return out;
}

export function createApp({ store, config, logger }) {
  const hub = createEventHub(store, logger);
  store.emitFn = event => hub.publish(event);

  const routes = [];
  const route = (method, pattern, options, handler) => {
    const keys = [];
    const regex = new RegExp(`^${pattern.replace(/:[A-Za-z0-9_]+/g, match => { keys.push(match.slice(1)); return '([^/]+)'; })}$`);
    routes.push({ method, regex, keys, auth: options.auth || 'required', handler });
  };

  route('GET', '/healthz', { auth: 'public' }, async () => ({ ok: true, service: 'kaidun-team-server', version: '1.0.0', time: new Date().toISOString() }));
  route('GET', '/auth/status', { auth: 'public' }, async () => ({ initialized: store.countMembers() > 0, teamName: store.getTeam().name }));

  route('POST', '/auth/bootstrap', { auth: 'public' }, async ({ body }) => {
    if (store.countMembers() > 0) throw new HttpError(409, 'ALREADY_INITIALIZED', 'The team has already been initialized.');
    const expected = config.bootstrapToken;
    if (!expected || !body.token || !timingSafeEqualText(String(body.token), String(expected))) {
      throw new HttpError(403, 'BOOTSTRAP_DENIED', 'Bootstrap token is missing or invalid.');
    }
    if (body.teamName) store.renameTeam(String(body.teamName));
    const member = store.createMember({ name: body.name, login: body.login, password: body.password, role: 'admin' });
    store.log(member.id, 'team.initialized', 'team', 'team', `初始化团队并创建管理员 ${member.name}`);
    const session = store.createSession(member.id);
    return { token: session.token, expiresAt: session.expiresAt, member, team: store.getTeam() };
  });

  route('POST', '/auth/login', { auth: 'public' }, async ({ body }) => {
    const member = store.verifyLogin(body.login, body.password);
    if (!member) throw new HttpError(401, 'BAD_CREDENTIALS', 'Login or password is incorrect.');
    const session = store.createSession(member.id);
    return { token: session.token, expiresAt: session.expiresAt, member, team: store.getTeam() };
  });

  route('POST', '/auth/logout', { auth: 'required' }, async ({ token }) => {
    store.deleteSession(token);
    return { ok: true };
  });

  route('GET', '/auth/me', { auth: 'required' }, async ({ member }) => ({ member, team: store.getTeam(), settings: store.getSettings() }));

  route('POST', '/auth/invites/accept', { auth: 'public' }, async ({ body }) => {
    const member = store.acceptInvite({ code: body.code, name: body.name, login: body.login, password: body.password });
    const session = store.createSession(member.id);
    return { token: session.token, expiresAt: session.expiresAt, member, team: store.getTeam() };
  });

  // members / invites
  route('GET', '/members', { auth: 'required' }, async () => ({ members: store.listMembers() }));
  route('POST', '/members', { auth: 'required' }, async ({ member, body }) => {
    requireAdmin(member);
    return { member: store.createMember({ name: body.name, login: body.login, password: body.password, role: body.role || 'agent', createdBy: member.id }) };
  });
  route('PATCH', '/members/:id', { auth: 'required' }, async ({ member, params, body }) => {
    requireAdmin(member);
    return { member: store.updateMember(member.id, params.id, body) };
  });
  route('POST', '/members/:id/disable', { auth: 'required' }, async ({ member, params }) => {
    requireAdmin(member);
    return { member: store.updateMember(member.id, params.id, { status: 'disabled' }) };
  });
  route('POST', '/members/:id/reset-password', { auth: 'required' }, async ({ member, params, body }) => {
    requireAdmin(member);
    return store.resetMemberPassword(member.id, params.id, body.password);
  });

  route('GET', '/invites', { auth: 'required' }, async ({ member }) => { requireAdmin(member); return { invites: store.listInvites() }; });
  route('POST', '/invites', { auth: 'required' }, async ({ member, body }) => { requireAdmin(member); return { invite: store.createInvite(member.id, { role: body.role || 'agent', expiresInHours: body.expiresInHours || 72 }) }; });
  route('DELETE', '/invites/:id', { auth: 'required' }, async ({ member, params }) => { requireAdmin(member); return store.deleteInvite(member.id, params.id); });

  // snapshot
  route('GET', '/snapshot', { auth: 'required' }, async ({ member }) => store.buildSnapshot(member.id));

  // conversations
  route('GET', '/conversations', { auth: 'required' }, async ({ member, query }) => {
    const snap = store.buildSnapshot(member.id);
    let items = snap.conversations;
    for (const key of ['status', 'priority', 'type']) {
      const value = query.get(key);
      if (value) items = items.filter(c => c[key] === value);
    }
    const assignee = query.get('assignee');
    if (assignee === 'me') items = items.filter(c => c.assigneeId === member.id);
    else if (assignee === 'unassigned') items = items.filter(c => !c.assigneeId);
    else if (assignee) items = items.filter(c => c.assigneeId === assignee);
    const q = String(query.get('q') || '').trim().toLowerCase();
    if (q) {
      items = items.filter(c => [c.id, c.subject, c.buyerName, c.buyerEmail, c.orderId, ...(c.messages || []).map(m => m.text || '')].join('\n').toLowerCase().includes(q));
    }
    const sort = query.get('sort') || 'priority';
    if (sort === 'updated') items = [...items].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const limit = Math.min(Math.max(Number(query.get('limit')) || 50, 1), 200);
    return { total: items.length, conversations: items.slice(0, limit) };
  });

  route('POST', '/conversations', { auth: 'required' }, async ({ member, body }) => {
    const input = { ...body };
    input.images = normalizeImagesInput(store, member.id, body.images);
    input.sellerNoteImages = normalizeImagesInput(store, member.id, body.sellerNoteImages);
    const result = store.createConversation(member.id, input);
    return { conversation: result.conversation, order: result.order };
  });

  route('GET', '/conversations/:id', { auth: 'required' }, async ({ member, params }) => store.getConversation(member.id, params.id));

  route('PATCH', '/conversations/:id', { auth: 'required' }, async ({ member, params, body }) => store.updateConversation(member.id, params.id, body));

  route('POST', '/conversations/batch-status', { auth: 'required' }, async ({ member, body }) => store.batchStatus(member.id, body));

  route('POST', '/conversations/:id/assign', { auth: 'required' }, async ({ member, params, body }) => store.assignConversation(member.id, params.id, body));
  route('POST', '/conversations/:id/read', { auth: 'required' }, async ({ member, params, body }) => store.markRead(member.id, params.id, body.upToSeq));
  route('POST', '/conversations/:id/messages', { auth: 'required' }, async ({ member, params, body }) => {
    const input = { ...body };
    input.images = normalizeImagesInput(store, member.id, body.images);
    input.sellerNoteImages = normalizeImagesInput(store, member.id, body.sellerNoteImages);
    return store.addMessage(member.id, params.id, input);
  });
  route('POST', '/conversations/:id/notes', { auth: 'required' }, async ({ member, params, body }) => {
    const input = { ...body };
    input.images = normalizeImagesInput(store, member.id, body.images);
    return store.appendNote(member.id, params.id, input);
  });
  route('POST', '/conversations/:id/reply', { auth: 'required' }, async ({ member, params, body }) => store.addReply(member.id, params.id, body));

  // orders
  route('GET', '/orders', { auth: 'required' }, async () => ({ orders: store.listOrders() }));
  route('PATCH', '/orders/:id', { auth: 'required' }, async ({ member, params, body }) => store.updateOrder(member.id, params.id, body));

  // templates
  route('GET', '/templates', { auth: 'required' }, async ({ member }) => ({ templates: store.listTemplates(member.id, { includeAll: member.role === 'admin' }) }));
  route('POST', '/templates', { auth: 'required' }, async ({ member, body }) => store.saveTemplate(member.id, body, { isAdmin: member.role === 'admin' }));
  route('PATCH', '/templates/:id', { auth: 'required' }, async ({ member, params, body }) => store.saveTemplate(member.id, { ...body, id: params.id }, { isAdmin: member.role === 'admin' }));
  route('DELETE', '/templates/:id', { auth: 'required' }, async ({ member, params }) => store.deleteTemplate(member.id, params.id, { isAdmin: member.role === 'admin' }));
  route('POST', '/templates/:id/approve', { auth: 'required' }, async ({ member, params, body }) => { requireAdmin(member); return store.reviewTemplate(member.id, params.id, 'approve', body.note || ''); });
  route('POST', '/templates/:id/reject', { auth: 'required' }, async ({ member, params, body }) => { requireAdmin(member); return store.reviewTemplate(member.id, params.id, 'reject', body.note || ''); });

  // knowledge
  route('GET', '/knowledge', { auth: 'required' }, async ({ member }) => ({ knowledge: store.listKnowledge(member.id, { includeAll: member.role === 'admin' }) }));
  route('GET', '/knowledge/search', { auth: 'required' }, async ({ query }) => {
    const q = String(query.get('q') || '').trim().toLowerCase();
    const limit = Math.min(Math.max(Number(query.get('limit')) || 5, 1), 20);
    if (!q) return { results: [] };
    const tokens = q.split(/[^a-z0-9\u4e00-\u9fa5]+/u).filter(Boolean);
    const scored = store.listKnowledge(null, { includeAll: true })
      .map(item => {
        const haystack = [item.title, item.category, item.content, ...(item.keywords || [])].join('\n').toLowerCase();
        let score = 0;
        if (haystack.includes(q)) score += 5;
        for (const token of tokens) {
          if (token.length < 2) continue;
          if ((item.keywords || []).some(k => String(k).toLowerCase().includes(token))) score += 3;
          if (String(item.title).toLowerCase().includes(token)) score += 2;
          if (String(item.content).toLowerCase().includes(token)) score += 1;
        }
        return { item, score };
      })
      .filter(entry => entry.score > 0)
      .sort((a, b) => b.score - a.score);
    return { results: scored.slice(0, limit).map(({ item }) => ({ id: item.id, title: item.title, category: item.category, keywords: item.keywords || [], excerpt: String(item.content || '').slice(0, 200) })) };
  });
  route('POST', '/knowledge', { auth: 'required' }, async ({ member, body }) => store.saveKnowledge(member.id, body, { isAdmin: member.role === 'admin' }));
  route('PATCH', '/knowledge/:id', { auth: 'required' }, async ({ member, params, body }) => store.saveKnowledge(member.id, { ...body, id: params.id }, { isAdmin: member.role === 'admin' }));
  route('DELETE', '/knowledge/:id', { auth: 'required' }, async ({ member, params }) => store.deleteKnowledge(member.id, params.id, { isAdmin: member.role === 'admin' }));
  route('POST', '/knowledge/:id/approve', { auth: 'required' }, async ({ member, params, body }) => { requireAdmin(member); return store.reviewKnowledge(member.id, params.id, 'approve', body.note || ''); });
  route('POST', '/knowledge/:id/reject', { auth: 'required' }, async ({ member, params, body }) => { requireAdmin(member); return store.reviewKnowledge(member.id, params.id, 'reject', body.note || ''); });

  // settings / team
  route('GET', '/settings', { auth: 'required' }, async () => ({ settings: store.getSettings(), version: store.settingsVersion() }));
  route('PUT', '/settings', { auth: 'required' }, async ({ member, body }) => { requireAdmin(member); return { settings: store.saveSettings(member.id, body), version: store.settingsVersion() }; });
  route('GET', '/team', { auth: 'required' }, async () => ({ team: store.getTeam() }));
  route('PUT', '/team', { auth: 'required' }, async ({ member, body }) => { requireAdmin(member); return { team: store.renameTeam(body.name) }; });

  // attachments
  route('POST', '/attachments', { auth: 'required' }, async ({ member, body }) => ({ attachment: store.saveAttachment(member.id, body) }));
  route('GET', '/attachments/:id', { auth: 'required' }, async ({ params }, req, res) => {
    const id = params.id;
    if (!/^[A-Za-z0-9._-]+$/u.test(id) || id.includes('..')) throw new HttpError(400, 'VALIDATION', 'Invalid attachment id.');
    const row = store.getAttachment(id);
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'Attachment was not found.');
    const file = path.join(config.uploadsDir, row.storage_path);
    let bytes;
    try { bytes = fs.readFileSync(file); } catch { throw new HttpError(404, 'NOT_FOUND', 'Attachment file is missing.'); }
    res.writeHead(200, {
      'content-type': row.media_type || 'application/octet-stream',
      'content-length': bytes.length,
      'cache-control': 'private, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    });
    res.end(bytes);
    return undefined;
  });

  // activity / import
  route('GET', '/activity', { auth: 'required' }, async ({ member, query }) => {
    const restrictActorId = member.role === 'admin' ? undefined : member.id;
    return {
      activity: store.listActivity({
        actorId: query.get('actor') || undefined,
        type: query.get('type') || undefined,
        before: query.get('before') || undefined,
        limit: query.get('limit') || 50,
        restrictActorId,
      }),
    };
  });
  route('POST', '/import', { auth: 'required' }, async ({ member, body }) => {
    requireAdmin(member);
    const state = body && body.state && typeof body.state === 'object' ? body.state : {};
    const counts = store.importState(member.id, state, { force: body.force === true });
    return { counts, snapshot: store.buildSnapshot(member.id) };
  });

  const server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url || '/', 'http://localhost'); } catch { sendJson(res, 400, { error: { code: 'BAD_REQUEST', message: 'Invalid URL.' } }); return; }
    const pathname = url.pathname.replace(/\/+$/u, '') || '/';
    const method = String(req.method || 'GET').toUpperCase();
    try {
      if (!pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Not found.' } });
        return;
      }
      const sub = pathname.slice('/api/v1'.length) || '/';
      const token = getToken(req, url);
      const member = token ? store.getSessionMember(token) : null;

      if (sub === '/events' && method === 'GET') {
        if (!member) throw new HttpError(401, 'UNAUTHENTICATED', 'Login is required.');
        const lastEventId = Number(req.headers['last-event-id'] || url.searchParams.get('lastEventId') || 0);
        hub.attach(res, lastEventId);
        return;
      }

      let matched = null;
      for (const entry of routes) {
        if (entry.method !== method) continue;
        const match = entry.regex.exec(sub);
        if (match) {
          matched = { entry, match };
          break;
        }
      }
      if (!matched) throw new HttpError(404, 'NOT_FOUND', `No API route for ${method} ${sub}.`);
      const { entry, match } = matched;
      if (entry.auth === 'required' && !member) throw new HttpError(401, 'UNAUTHENTICATED', 'Login is required.');
      const params = {};
      entry.keys.forEach((key, index) => { params[key] = decodeURIComponent(match[index + 1]); });
      let body = {};
      if (method !== 'GET' && method !== 'HEAD') {
        body = await readBody(req, Math.min(config.maxRequestBodyBytes || MAX_BODY_BYTES, MAX_BODY_BYTES));
      }
      const result = await entry.handler({ req, res, params, query: url.searchParams, body, member, token }, req, res);
      if (res.writableEnded || res.headersSent) return;
      sendJson(res, 200, result === undefined ? { ok: true } : result);
    } catch (error) {
      if (!res.headersSent) sendError(res, error);
      if (!(error instanceof HttpError)) logger.error(`[api] ${method} ${pathname} failed:`, error);
      else logger.debug?.(`[api] ${method} ${pathname} -> ${error.status} ${error.code}: ${error.message}`);
    }
  });
  server.on('close', () => hub.closeAll());
  return { server, hub };
}
