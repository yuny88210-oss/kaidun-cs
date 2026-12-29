import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword, verifyPassword, newToken, sha256, inviteCode, timingSafeEqualText } from './security.js';

export const CASE_STATUSES = ['open', 'pending', 'replied', 'closed'];
export const PRIORITIES = ['high', 'medium', 'low'];
export const CASE_TYPES = ['late_shipment', 'tracking', 'damaged', 'return', 'cancel', 'feedback', 'other'];
export const CHANNELS = ['email', 'amazon', 'phone'];
export const ORDER_STATUSES = ['pending', 'shipped', 'delivered', 'returned'];
export const ROLES = ['admin', 'agent'];
export const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

const TEAM_ID = 'team';
const PRIORITY_WEIGHT = { high: 0, medium: 1, low: 2 };
const TYPE_PATTERNS = [
  ['cancel', /cancel|取消|do not ship|don't ship|don’t ship|before it ships/i],
  ['damaged', /damag|broken|torn|defect|wrong item|missing part|破损|损坏|错发|漏发|缺件|补发/i],
  ['return', /return|send it back|退货|退回/i],
  ['tracking', /tracking|track no|label created|carrier|物流单号|跟踪|查件/i],
  ['late_shipment', /late|delay|never arrived|not arrived|hasn't arrived|has not arrived|still waiting|延迟|迟到|未收到|没收到|还没到/i],
  ['feedback', /review|feedback|star|rating|评价|差评/i],
];
const PRIORITY_BY_TYPE = {
  late_shipment: 'high',
  cancel: 'high',
  damaged: 'high',
  tracking: 'medium',
  return: 'medium',
  feedback: 'low',
  other: 'medium',
};
const MEMBER_COLORS = ['#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#ef4444', '#84cc16'];
const DEFAULT_SETTINGS = {
  storeName: 'Kaidun Direct (US)',
  sellerName: 'Alex · Kaidun Support',
  supportEmail: '',
  signature: 'Kaidun Customer Care',
  handlingDays: 2,
  returnDays: 30,
  defaultLanguage: 'en',
};

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function nowIso() {
  return new Date().toISOString();
}

function parseJson(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

function text(value, field, { max = 4000, required = true, min = 0 } = {}) {
  const raw = value === undefined || value === null ? '' : String(value);
  const clean = raw.trim();
  if (required && !clean) throw new HttpError(400, 'VALIDATION', `${field} is required.`);
  if (clean.length < min) throw new HttpError(400, 'VALIDATION', `${field} is too short.`);
  if (clean.length > max) throw new HttpError(400, 'VALIDATION', `${field} is too long (max ${max} characters).`);
  return clean;
}

function bool(value) {
  return value === true || value === 'true' || value === 1;
}

export function classifyType(source) {
  const value = String(source || '');
  for (const [type, pattern] of TYPE_PATTERNS) {
    if (pattern.test(value)) return type;
  }
  return 'other';
}

function fallbackSubject(message) {
  const clean = String(message || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '新客服';
  return clean.length <= 60 ? clean : `${clean.slice(0, 57)}...`;
}

export function openDatabase(dbFile) {
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      name TEXT NOT NULL,
      login TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'agent',
      status TEXT NOT NULL DEFAULT 'active',
      color TEXT NOT NULL DEFAULT '#3b82f6',
      created_at TEXT NOT NULL,
      last_seen_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS invites (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      code_hash TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'agent',
      created_by TEXT,
      expires_at TEXT NOT NULL,
      used_by TEXT,
      used_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      priority TEXT NOT NULL DEFAULT 'medium',
      type TEXT NOT NULL DEFAULT 'other',
      channel TEXT NOT NULL DEFAULT 'email',
      buyer_name TEXT NOT NULL DEFAULT 'Customer',
      buyer_email TEXT NOT NULL DEFAULT '',
      order_id TEXT NOT NULL DEFAULT '',
      assignee_id TEXT,
      assigned_by TEXT,
      assigned_at TEXT,
      created_by TEXT,
      updated_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_message_at TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      tags_json TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      conversation_id TEXT NOT NULL,
      team_id TEXT NOT NULL,
      role TEXT NOT NULL,
      author_id TEXT,
      text TEXT NOT NULL DEFAULT '',
      images_json TEXT NOT NULL DEFAULT '[]',
      meta_json TEXT NOT NULL DEFAULT '{}',
      seller_note_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (conversation_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conv_seq ON messages(conversation_id, seq);
    CREATE TABLE IF NOT EXISTS conversation_reads (
      conversation_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      last_read_seq INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (conversation_id, member_id)
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      asin TEXT NOT NULL DEFAULT '',
      sku TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      buyer_name TEXT NOT NULL DEFAULT '',
      buyer_email TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 1,
      price REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      purchase_date TEXT NOT NULL DEFAULT '',
      ship_by_date TEXT NOT NULL DEFAULT '',
      carrier TEXT NOT NULL DEFAULT '',
      tracking_number TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      note TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT,
      updated_at TEXT,
      created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      key TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'published',
      created_by TEXT,
      updated_by TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      review_note TEXT NOT NULL DEFAULT '',
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS knowledge (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      keywords_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'published',
      created_by TEXT,
      updated_by TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      review_note TEXT NOT NULL DEFAULT '',
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      conversation_id TEXT,
      message_id TEXT,
      filename TEXT NOT NULL DEFAULT '',
      media_type TEXT NOT NULL DEFAULT '',
      size INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL DEFAULT '',
      storage_path TEXT NOT NULL DEFAULT '',
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_id TEXT NOT NULL,
      actor_id TEXT,
      action TEXT NOT NULL,
      object_type TEXT NOT NULL DEFAULT '',
      object_id TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      diff_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      team_id TEXT PRIMARY KEY,
      data_json TEXT NOT NULL DEFAULT '{}',
      version INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_id TEXT NOT NULL,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
  `);
  const row = db.prepare('SELECT version FROM migrations WHERE version = 1').get();
  if (!row) {
    db.prepare('INSERT INTO migrations (version, applied_at) VALUES (1, ?)').run(nowIso());
  }
}

function mediaTypeFromName(filename, mediaType) {
  const type = String(mediaType || '').toLowerCase();
  if (IMAGE_MEDIA_TYPES.includes(type)) return type;
  const ext = String(filename || '').toLowerCase().split('.').pop();
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  return '';
}

function sniffImage(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 6 && bytes.slice(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  if (bytes.length >= 12 && bytes.slice(0, 4).toString('ascii') === 'RIFF' && bytes.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return '';
}

export class TeamStore {
  constructor(db, config, { emit } = {}) {
    this.db = db;
    this.config = config;
    this.emitFn = typeof emit === 'function' ? emit : () => {};
    this.teamId = TEAM_ID;
  }

  // ---------- low level ----------
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    }
  }

  emit(type, payload = {}) {
    const id = this.addEvent(type, payload);
    try { this.emitFn({ id, type, payload, at: nowIso() }); } catch { /* subscribers must not break writes */ }
    return id;
  }

  addEvent(type, payload) {
    const info = this.db.prepare('INSERT INTO events (team_id, type, payload_json, created_at) VALUES (?, ?, ?, ?)')
      .run(this.teamId, String(type), JSON.stringify(payload || {}), nowIso());
    const id = Number(info.lastInsertRowid);
    this.db.exec('DELETE FROM events WHERE id < (SELECT COALESCE(MAX(id), 0) FROM events) - 2000');
    return id;
  }

  eventsSince(lastId, limit = 500) {
    const rows = this.db.prepare('SELECT * FROM events WHERE team_id = ? AND id > ? ORDER BY id ASC LIMIT ?').all(this.teamId, Number(lastId) || 0, Math.min(Math.max(Number(limit) || 500, 1), 1000));
    return rows.map(row => ({ id: row.id, type: row.type, payload: parseJson(row.payload_json, {}), at: row.created_at }));
  }

  // ---------- team / settings ----------
  ensureTeam(defaultName = 'Kaidun Team') {
    const existing = this.db.prepare('SELECT * FROM teams WHERE id = ?').get(this.teamId);
    if (existing) return existing;
    const stamp = nowIso();
    this.db.prepare('INSERT INTO teams (id, name, created_at) VALUES (?, ?, ?)').run(this.teamId, defaultName || 'Kaidun Team', stamp);
    this.db.prepare('INSERT OR IGNORE INTO settings (team_id, data_json, version, updated_at) VALUES (?, ?, 1, ?)').run(this.teamId, JSON.stringify(DEFAULT_SETTINGS), stamp);
    return this.db.prepare('SELECT * FROM teams WHERE id = ?').get(this.teamId);
  }

  getTeam() {
    const team = this.ensureTeam(this.config?.teamName || 'Kaidun Team');
    return { id: team.id, name: team.name, createdAt: team.created_at };
  }

  renameTeam(name) {
    const clean = text(name, 'name', { max: 120 });
    this.db.prepare('UPDATE teams SET name = ? WHERE id = ?').run(clean, this.teamId);
    return this.getTeam();
  }

  getSettings() {
    this.ensureTeam(this.config?.teamName || 'Kaidun Team');
    const row = this.db.prepare('SELECT * FROM settings WHERE team_id = ?').get(this.teamId);
    return { ...DEFAULT_SETTINGS, ...(row ? parseJson(row.data_json, {}) : {}) };
  }

  settingsVersion() {
    const row = this.db.prepare('SELECT version FROM settings WHERE team_id = ?').get(this.teamId);
    return row ? row.version : 1;
  }

  saveSettings(actorId, input = {}) {
    const next = {};
    if (input.storeName !== undefined) next.storeName = text(input.storeName, 'storeName', { max: 160, required: false });
    if (input.sellerName !== undefined) next.sellerName = text(input.sellerName, 'sellerName', { max: 160, required: false });
    if (input.supportEmail !== undefined) next.supportEmail = text(input.supportEmail, 'supportEmail', { max: 200, required: false });
    if (input.signature !== undefined) next.signature = text(input.signature, 'signature', { max: 400, required: false });
    if (input.handlingDays !== undefined) {
      const days = Number(input.handlingDays);
      if (!Number.isFinite(days) || days < 0 || days > 30) throw new HttpError(400, 'VALIDATION', 'handlingDays must be a number between 0 and 30.');
      next.handlingDays = Math.round(days);
    }
    if (input.returnDays !== undefined) {
      const days = Number(input.returnDays);
      if (!Number.isFinite(days) || days < 0 || days > 120) throw new HttpError(400, 'VALIDATION', 'returnDays must be a number between 0 and 120.');
      next.returnDays = Math.round(days);
    }
    if (input.defaultLanguage !== undefined) {
      if (!['en', 'zh'].includes(input.defaultLanguage)) throw new HttpError(400, 'VALIDATION', 'defaultLanguage must be "en" or "zh".');
      next.defaultLanguage = input.defaultLanguage;
    }
    if (Object.keys(next).length === 0) throw new HttpError(400, 'VALIDATION', 'No updatable fields were provided.');
    const saved = this.tx(() => {
      const merged = { ...this.getSettings(), ...next };
      const version = this.settingsVersion() + 1;
      this.db.prepare('UPDATE settings SET data_json = ?, version = ?, updated_by = ?, updated_at = ? WHERE team_id = ?')
        .run(JSON.stringify(merged), version, actorId || null, nowIso(), this.teamId);
      this.log(actorId, 'settings.updated', 'settings', 'team', '更新团队设置', { ...next });
      return merged;
    });
    this.emit('settings.updated', { version: this.settingsVersion() });
    return saved;
  }

  // ---------- members / auth ----------
  countMembers() {
    return this.db.prepare('SELECT COUNT(*) AS n FROM members').get().n;
  }

  countAdmins() {
    return this.db.prepare("SELECT COUNT(*) AS n FROM members WHERE role = 'admin' AND status = 'active'").get().n;
  }

  mapMember(row) {
    if (!row) return null;
    return {
      id: row.id, name: row.name, login: row.login, role: row.role, status: row.status,
      color: row.color, createdAt: row.created_at, lastSeenAt: row.last_seen_at || null,
    };
  }

  getMember(id) {
    return this.mapMember(this.db.prepare('SELECT * FROM members WHERE id = ?').get(String(id || '')));
  }

  getMemberByLogin(login) {
    const clean = String(login || '').trim().toLowerCase();
    if (!clean) return null;
    return this.mapMember(this.db.prepare('SELECT * FROM members WHERE lower(login) = ?').get(clean));
  }

  listMembers() {
    return this.db.prepare("SELECT * FROM members ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, created_at ASC").all().map(row => this.mapMember(row));
  }

  createMember({ name, login, password, role = 'agent', createdBy = null, color = null }) {
    const cleanName = text(name, 'name', { max: 80 });
    const cleanLogin = String(login || '').trim().toLowerCase();
    if (!cleanLogin) throw new HttpError(400, 'VALIDATION', 'login is required.');
    if (!/^[a-z0-9._@+-]{2,80}$/.test(cleanLogin)) throw new HttpError(400, 'VALIDATION', 'login may only contain letters, numbers, . _ @ + - (2-80 characters).');
    if (String(password || '').length < 8) throw new HttpError(400, 'VALIDATION', 'password must be at least 8 characters.');
    if (!ROLES.includes(role)) throw new HttpError(400, 'VALIDATION', `role must be one of: ${ROLES.join(', ')}.`);
    if (this.getMemberByLogin(cleanLogin)) throw new HttpError(409, 'LOGIN_TAKEN', 'That login is already in use.');
    const count = this.countMembers();
    const chosenColor = color || MEMBER_COLORS[count % MEMBER_COLORS.length];
    const id = `USR-${crypto.randomBytes(5).toString('hex')}`;
    const stamp = nowIso();
    this.db.prepare('INSERT INTO members (id, team_id, name, login, password_hash, role, status, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, this.teamId, cleanName, cleanLogin, hashPassword(password), role, 'active', chosenColor, stamp);
    const member = this.getMember(id);
    if (createdBy) this.log(createdBy, 'member.created', 'member', id, `创建成员 ${member.name}`, { login: cleanLogin, role });
    this.emit('member.created', { memberId: id });
    return member;
  }

  updateMember(actorId, id, input = {}) {
    const member = this.getMember(id);
    if (!member) throw new HttpError(404, 'NOT_FOUND', 'Member was not found.');
    const patch = {};
    if (input.name !== undefined) patch.name = text(input.name, 'name', { max: 80 });
    if (input.role !== undefined) {
      if (!ROLES.includes(input.role)) throw new HttpError(400, 'VALIDATION', `role must be one of: ${ROLES.join(', ')}.`);
      patch.role = input.role;
    }
    if (input.status !== undefined) {
      if (!['active', 'disabled'].includes(input.status)) throw new HttpError(400, 'VALIDATION', 'status must be active or disabled.');
      patch.status = input.status;
    }
    if (input.color !== undefined) patch.color = text(input.color, 'color', { max: 32 });
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'VALIDATION', 'No updatable fields were provided.');
    if (patch.role && patch.role !== 'admin' && member.role === 'admin' && this.countAdmins() <= 1) {
      throw new HttpError(409, 'LAST_ADMIN', 'The last admin cannot be demoted.');
    }
    if (patch.status === 'disabled' && member.role === 'admin' && this.countAdmins() <= 1) {
      throw new HttpError(409, 'LAST_ADMIN', 'The last admin cannot be disabled.');
    }
    const sets = [];
    const values = [];
    for (const [key, value] of Object.entries(patch)) {
      sets.push(`${key} = ?`);
      values.push(value);
    }
    this.db.prepare(`UPDATE members SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
    if (patch.status === 'disabled') this.db.prepare('DELETE FROM sessions WHERE member_id = ?').run(id);
    const updated = this.getMember(id);
    const summary = patch.status ? (patch.status === 'disabled' ? `停用成员 ${updated.name}` : `启用成员 ${updated.name}`)
      : patch.role ? `调整成员 ${updated.name} 角色为 ${updated.role}` : `修改成员 ${updated.name}`;
    this.log(actorId, 'member.updated', 'member', id, summary, patch);
    this.emit('member.updated', { memberId: id });
    return updated;
  }

  resetMemberPassword(actorId, id, password) {
    const member = this.getMember(id);
    if (!member) throw new HttpError(404, 'NOT_FOUND', 'Member was not found.');
    if (String(password || '').length < 8) throw new HttpError(400, 'VALIDATION', 'password must be at least 8 characters.');
    this.db.prepare('UPDATE members SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
    this.db.prepare('DELETE FROM sessions WHERE member_id = ?').run(id);
    this.log(actorId, 'member.password.reset', 'member', id, `重置成员 ${member.name} 的密码`);
    this.emit('member.updated', { memberId: id });
    return { ok: true };
  }

  verifyLogin(login, password) {
    const clean = String(login || '').trim().toLowerCase();
    const row = this.db.prepare('SELECT * FROM members WHERE lower(login) = ?').get(clean);
    if (!row || row.status !== 'active') return null;
    if (!verifyPassword(password, row.password_hash)) return null;
    return this.mapMember(row);
  }

  createSession(memberId) {
    const token = newToken(32);
    const days = this.config?.sessionDays || 30;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    this.db.prepare('INSERT INTO sessions (token_hash, member_id, expires_at, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(token), memberId, expiresAt, nowIso(), nowIso());
    this.db.prepare('UPDATE members SET last_seen_at = ? WHERE id = ?').run(nowIso(), memberId);
    return { token, expiresAt };
  }

  getSessionMember(token) {
    if (!token) return null;
    const hash = sha256(token);
    const session = this.db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(hash);
    if (!session) return null;
    if (new Date(session.expires_at).getTime() < Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
      return null;
    }
    const member = this.getMember(session.member_id);
    if (!member || member.status !== 'active') return null;
    this.db.prepare('UPDATE sessions SET last_used_at = ? WHERE token_hash = ?').run(nowIso(), hash);
    this.db.prepare('UPDATE members SET last_seen_at = ? WHERE id = ?').run(nowIso(), member.id);
    return member;
  }

  deleteSession(token) {
    if (!token) return;
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  // ---------- invites ----------
  createInvite(actorId, { role = 'agent', expiresInHours = 72 } = {}) {
    if (!ROLES.includes(role)) throw new HttpError(400, 'VALIDATION', `role must be one of: ${ROLES.join(', ')}.`);
    const hours = Number(expiresInHours);
    if (!Number.isFinite(hours) || hours < 1 || hours > 24 * 30) throw new HttpError(400, 'VALIDATION', 'expiresInHours must be between 1 and 720.');
    const code = inviteCode();
    const id = `INV-${crypto.randomBytes(5).toString('hex')}`;
    const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
    this.db.prepare('INSERT INTO invites (id, team_id, code_hash, role, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, this.teamId, sha256(code), role, actorId || null, expiresAt, nowIso());
    this.log(actorId, 'invite.created', 'invite', id, `生成 ${role === 'admin' ? '管理员' : '客服'} 邀请码`);
    this.emit('invite.created', { inviteId: id });
    return { id, code, role, expiresAt };
  }

  listInvites() {
    const rows = this.db.prepare(`
      SELECT i.*, c.name AS created_by_name, u.name AS used_by_name
      FROM invites i
      LEFT JOIN members c ON c.id = i.created_by
      LEFT JOIN members u ON u.id = i.used_by
      WHERE i.team_id = ?
      ORDER BY i.created_at DESC LIMIT 100
    `).all(this.teamId);
    return rows.map(row => ({
      id: row.id, role: row.role, createdBy: row.created_by, createdByName: row.created_by_name || '',
      expiresAt: row.expires_at, usedBy: row.used_by, usedByName: row.used_by_name || '', usedAt: row.used_at || null,
      createdAt: row.created_at, expired: new Date(row.expires_at).getTime() < Date.now(),
    }));
  }

  deleteInvite(actorId, id) {
    const info = this.db.prepare('DELETE FROM invites WHERE id = ? AND team_id = ?').run(String(id || ''), this.teamId);
    if (!info.changes) throw new HttpError(404, 'NOT_FOUND', 'Invite was not found.');
    this.log(actorId, 'invite.deleted', 'invite', id, '删除邀请码');
    this.emit('invite.deleted', { inviteId: id });
    return { deleted: id };
  }

  acceptInvite({ code, name, login, password }) {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) throw new HttpError(400, 'VALIDATION', 'invite code is required.');
    const row = this.db.prepare('SELECT * FROM invites WHERE code_hash = ? AND team_id = ?').get(sha256(cleanCode), this.teamId);
    if (!row) throw new HttpError(400, 'INVITE_INVALID', 'Invite code is invalid.');
    if (row.used_by) throw new HttpError(409, 'INVITE_USED', 'Invite code has already been used.');
    if (new Date(row.expires_at).getTime() < Date.now()) throw new HttpError(410, 'INVITE_EXPIRED', 'Invite code has expired.');
    const member = this.createMember({ name, login, password, role: row.role, createdBy: null });
    this.db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE id = ?').run(member.id, nowIso(), row.id);
    this.log(member.id, 'invite.accepted', 'member', member.id, `使用邀请码加入团队：${member.name}`);
    this.emit('member.created', { memberId: member.id });
    return member;
  }

  // ---------- activity ----------
  log(actorId, action, objectType, objectId, summary, diff) {
    try {
      this.db.prepare('INSERT INTO activity_logs (team_id, actor_id, action, object_type, object_id, summary, diff_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(this.teamId, actorId || null, String(action), String(objectType || ''), String(objectId || ''), String(summary || ''), JSON.stringify(diff || {}), nowIso());
    } catch { /* activity logging must not fail the write */ }
  }

  listActivity({ actorId, type, before, limit, restrictActorId } = {}) {
    const where = ['a.team_id = ?'];
    const params = [this.teamId];
    const actor = restrictActorId || actorId;
    if (actor) { where.push('a.actor_id = ?'); params.push(String(actor)); }
    if (type) { where.push('a.action LIKE ?'); params.push(`${String(type)}%`); }
    if (before) { where.push('a.id < ?'); params.push(Number(before)); }
    const max = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const rows = this.db.prepare(`
      SELECT a.*, m.name AS actor_name FROM activity_logs a
      LEFT JOIN members m ON m.id = a.actor_id
      WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT ?
    `).all(...params, max);
    return rows.map(row => ({
      id: row.id, actorId: row.actor_id, actorName: row.actor_name || '系统', action: row.action,
      objectType: row.object_type, objectId: row.object_id, summary: row.summary,
      diff: parseJson(row.diff_json, {}), at: row.created_at,
    }));
  }

  // ---------- attachments ----------
  saveAttachment(actorId, input = {}) {
    const mediaType = mediaTypeFromName(input.name || input.filename || '', input.mediaType || '');
    if (!mediaType) throw new HttpError(400, 'VALIDATION', 'Unsupported image type. Only PNG, JPEG, WebP and GIF are accepted.');
    let base64 = String(input.data || input.base64 || '');
    if (base64.startsWith('data:')) {
      const comma = base64.indexOf(',');
      if (comma < 0) throw new HttpError(400, 'VALIDATION', 'Invalid image data.');
      base64 = base64.slice(comma + 1);
    }
    let bytes;
    try { bytes = Buffer.from(base64, 'base64'); } catch { throw new HttpError(400, 'VALIDATION', 'Invalid image data.'); }
    if (!bytes || bytes.length === 0) throw new HttpError(400, 'VALIDATION', 'Image data is empty.');
    if (bytes.length > (this.config?.maxAttachmentBytes || 4 * 1024 * 1024)) throw new HttpError(413, 'IMAGE_TOO_LARGE', 'Image is too large (max 4 MB).');
    const sniffed = sniffImage(bytes);
    if (!sniffed) throw new HttpError(400, 'VALIDATION', 'File content is not a supported image.');
    const ext = sniffed === 'image/png' ? 'png' : sniffed === 'image/jpeg' ? 'jpg' : sniffed === 'image/webp' ? 'webp' : 'gif';
    const id = `att-${crypto.randomBytes(8).toString('hex')}.${ext}`;
    const dir = this.config.uploadsDir;
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, id);
    fs.writeFileSync(file, bytes);
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    this.db.prepare('INSERT INTO attachments (id, team_id, conversation_id, message_id, filename, media_type, size, sha256, storage_path, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, this.teamId, input.conversationId || null, null, String(input.name || input.filename || id).slice(0, 200), sniffed, bytes.length, hash, id, actorId || null, nowIso());
    return { id, mediaType: sniffed, filename: String(input.name || id), size: bytes.length };
  }

  getAttachment(id) {
    const row = this.db.prepare('SELECT * FROM attachments WHERE id = ? AND team_id = ?').get(String(id || ''), this.teamId);
    return row || null;
  }

  linkAttachment(id, conversationId, messageId) {
    this.db.prepare('UPDATE attachments SET conversation_id = ?, message_id = ? WHERE id = ?').run(conversationId || null, messageId || null, id);
  }

  // ---------- orders ----------
  mapOrder(row) {
    return {
      id: row.id, asin: row.asin, sku: row.sku, title: row.title, buyerName: row.buyer_name,
      buyerEmail: row.buyer_email, quantity: row.quantity, price: row.price, currency: row.currency,
      purchaseDate: row.purchase_date, shipByDate: row.ship_by_date, carrier: row.carrier,
      trackingNumber: row.tracking_number, status: row.status, note: row.note,
      version: row.version, updatedBy: row.updated_by, updatedAt: row.updated_at,
    };
  }

  listOrders() {
    return this.db.prepare('SELECT * FROM orders WHERE team_id = ? ORDER BY ship_by_date ASC').all(this.teamId).map(row => this.mapOrder(row));
  }

  getOrder(id) {
    const row = this.db.prepare('SELECT * FROM orders WHERE id = ? AND team_id = ?').get(String(id || ''), this.teamId);
    return row ? this.mapOrder(row) : null;
  }

  updateOrder(actorId, orderId, input = {}) {
    const existing = this.getOrder(orderId);
    if (!existing) throw new HttpError(404, 'NOT_FOUND', `Order ${orderId} was not found.`);
    const patch = {};
    if (input.carrier !== undefined) patch.carrier = text(input.carrier, 'carrier', { max: 120, required: false });
    if (input.trackingNumber !== undefined) patch.trackingNumber = text(input.trackingNumber, 'trackingNumber', { max: 160, required: false });
    if (input.fulfillmentStatus !== undefined) {
      if (!ORDER_STATUSES.includes(input.fulfillmentStatus)) throw new HttpError(400, 'VALIDATION', `fulfillmentStatus must be one of: ${ORDER_STATUSES.join(', ')}.`);
      patch.status = input.fulfillmentStatus;
    }
    if (input.status !== undefined) {
      if (!ORDER_STATUSES.includes(input.status)) throw new HttpError(400, 'VALIDATION', `status must be one of: ${ORDER_STATUSES.join(', ')}.`);
      patch.status = input.status;
    }
    if (input.note !== undefined) patch.note = text(input.note, 'note', { max: 1000, required: false });
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'VALIDATION', 'No updatable fields were provided.');
    if (input.version !== undefined && Number(input.version) !== existing.version) {
      throw new HttpError(409, 'CONFLICT', 'Order was updated by another member. Refresh and try again.', { order: existing });
    }
    const sets = [];
    const values = [];
    const columns = { carrier: 'carrier', trackingNumber: 'tracking_number', status: 'status', note: 'note' };
    for (const [key, value] of Object.entries(patch)) {
      sets.push(`${columns[key]} = ?`);
      values.push(value);
    }
    sets.push('version = version + 1', 'updated_by = ?', 'updated_at = ?');
    values.push(actorId || null, nowIso());
    this.db.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ? AND team_id = ?`).run(...values, String(orderId), this.teamId);
    const updated = this.getOrder(orderId);
    this.log(actorId, 'order.updated', 'order', orderId, `更新订单 ${orderId} 发货信息`, patch);
    this.emit('order.updated', { orderId });
    return { order: updated };
  }

  // ---------- conversations ----------
  mapConversationRow(row) {
    return {
      id: row.id, orderId: row.order_id || '', buyerName: row.buyer_name || '', buyerEmail: row.buyer_email || '',
      subject: row.subject || '', channel: row.channel || 'email', type: row.type || 'other',
      priority: row.priority || 'medium', status: row.status || 'open', tags: parseJson(row.tags_json, []),
      createdAt: row.created_at, updatedAt: row.updated_at, lastMessageAt: row.last_message_at || null,
      version: row.version, assigneeId: row.assignee_id || null, assigneeName: row.assignee_name || '',
      assignedBy: row.assigned_by || null, assignedByName: row.assigned_by_name || '', assignedAt: row.assigned_at || null,
      createdBy: row.created_by || null, createdByName: row.created_by_name || '',
      updatedBy: row.updated_by || null, updatedByName: row.updated_by_name || '',
      lastReadSeq: Number(row.last_read_seq || 0), unreadCount: Number(row.unread_count || 0),
    };
  }

  mapMessageRow(row) {
    const mapImages = (list) => (Array.isArray(list) ? list : []).map((item) => {
      const id = typeof item === 'string' ? item : (item && item.id)
      if (!id) return null
      const att = this.getAttachment(String(id))
      if (att) return { id: att.id, name: att.filename || att.id, mediaType: att.media_type || 'image/png' }
      if (item && typeof item === 'object') return item
      return { id: String(id), name: String(id), mediaType: 'image/png' }
    }).filter(Boolean)
    const message = { id: row.id, seq: row.seq, role: row.role, at: row.created_at, text: row.text || '' };
    const images = mapImages(parseJson(row.images_json, []));
    if (images.length > 0) message.images = images;
    const meta = parseJson(row.meta_json, {});
    if (meta && typeof meta === 'object' && Object.keys(meta).length > 0) message.meta = meta;
    const note = row.seller_note_json ? parseJson(row.seller_note_json, null) : null;
    if (note && typeof note === 'object') {
      const noteImages = mapImages(note.images);
      const cleanNote = { ...(note.text ? { text: note.text } : {}), ...(noteImages.length > 0 ? { images: noteImages } : {}) };
      if (cleanNote.text || cleanNote.images) message.sellerNote = cleanNote;
    }
    return message;
  }

  messagesFor(conversationId) {
    return this.db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq ASC').all(String(conversationId)).map(row => this.mapMessageRow(row));
  }

  buildConversation(conversationId, memberId) {
    const row = this.db.prepare(`
      SELECT c.*, a.name AS assignee_name, cb.name AS created_by_name, ub.name AS updated_by_name, ab.name AS assigned_by_name,
             COALESCE(r.last_read_seq, 0) AS last_read_seq,
             (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.seq > COALESCE(r.last_read_seq, 0) AND m.role IN ('buyer', 'seller')) AS unread_count
      FROM conversations c
      LEFT JOIN members a ON a.id = c.assignee_id
      LEFT JOIN members cb ON cb.id = c.created_by
      LEFT JOIN members ub ON ub.id = c.updated_by
      LEFT JOIN members ab ON ab.id = c.assigned_by
      LEFT JOIN conversation_reads r ON r.conversation_id = c.id AND r.member_id = ?
      WHERE c.id = ? AND c.team_id = ?
    `).get(String(memberId || ''), String(conversationId), this.teamId);
    if (!row) return null;
    const conversation = this.mapConversationRow(row);
    conversation.messages = this.messagesFor(conversationId);
    return conversation;
  }

  getConversation(memberId, conversationId) {
    const conversation = this.buildConversation(conversationId, memberId);
    if (!conversation) throw new HttpError(404, 'NOT_FOUND', `Conversation ${conversationId} was not found.`);
    const order = conversation.orderId ? this.getOrder(conversation.orderId) : null;
    return { conversation, order };
  }

  requireConversation(conversationId) {
    const row = this.db.prepare('SELECT * FROM conversations WHERE id = ? AND team_id = ?').get(String(conversationId || ''), this.teamId);
    if (!row) throw new HttpError(404, 'NOT_FOUND', `Conversation ${conversationId} was not found.`);
    return row;
  }

  mapTemplate(row) {
    return {
      id: row.id, key: row.key, name: row.name, category: row.category, subject: row.subject, body: row.body,
      status: row.status, createdBy: row.created_by || null, updatedBy: row.updated_by || null,
      version: row.version, reviewNote: row.review_note || '', createdAt: row.created_at, updatedAt: row.updated_at,
    };
  }

  mapKnowledge(row) {
    return {
      id: row.id, title: row.title, category: row.category, content: row.content,
      keywords: parseJson(row.keywords_json, []), status: row.status,
      createdBy: row.created_by || null, updatedBy: row.updated_by || null,
      version: row.version, reviewNote: row.review_note || '', createdAt: row.created_at, updatedAt: row.updated_at,
    };
  }

  listTemplates(memberId, { includeAll = false } = {}) {
    const rows = this.db.prepare('SELECT * FROM templates WHERE team_id = ? ORDER BY created_at ASC').all(this.teamId);
    return rows.map(row => this.mapTemplate(row)).filter(item => includeAll || item.status === 'published' || item.createdBy === memberId || item.updatedBy === memberId);
  }

  listKnowledge(memberId, { includeAll = false } = {}) {
    const rows = this.db.prepare('SELECT * FROM knowledge WHERE team_id = ? ORDER BY created_at ASC').all(this.teamId);
    return rows.map(row => this.mapKnowledge(row)).filter(item => includeAll || item.status === 'published' || item.createdBy === memberId || item.updatedBy === memberId);
  }

  nextPrefixedId(prefix, table, width = 4) {
    const rows = this.db.prepare(`SELECT id FROM ${table}`).all();
    let max = 1000;
    for (const row of rows) {
      const match = new RegExp(`^${prefix}-(\\d+)$`).exec(String(row.id || ''));
      if (match) max = Math.max(max, Number(match[1]));
    }
    return `${prefix}-${String(max + 1).padStart(width, '0')}`;
  }

  buildSnapshot(memberId) {
    const me = this.getMember(memberId);
    if (!me) throw new HttpError(401, 'UNAUTHENTICATED', 'Session is not valid.');
    const team = this.getTeam();
    const members = this.listMembers();
    const rows = this.db.prepare(`
      SELECT c.*, a.name AS assignee_name, cb.name AS created_by_name, ub.name AS updated_by_name, ab.name AS assigned_by_name,
             COALESCE(r.last_read_seq, 0) AS last_read_seq,
             (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.seq > COALESCE(r.last_read_seq, 0) AND m.role IN ('buyer', 'seller')) AS unread_count
      FROM conversations c
      LEFT JOIN members a ON a.id = c.assignee_id
      LEFT JOIN members cb ON cb.id = c.created_by
      LEFT JOIN members ub ON ub.id = c.updated_by
      LEFT JOIN members ab ON ab.id = c.assigned_by
      LEFT JOIN conversation_reads r ON r.conversation_id = c.id AND r.member_id = ?
      WHERE c.team_id = ?
      ORDER BY CASE c.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, c.updated_at DESC
    `).all(me.id, this.teamId);
    const conversations = rows.map(row => {
      const conversation = this.mapConversationRow(row);
      conversation.messages = this.messagesFor(conversation.id);
      return conversation;
    });
    const isAdmin = me.role === 'admin';
    return {
      conversations,
      orders: this.listOrders(),
      templates: this.listTemplates(me.id, { includeAll: isAdmin }),
      knowledge: this.listKnowledge(me.id, { includeAll: isAdmin }),
      settings: this.getSettings(),
      team: { id: team.id, name: team.name, memberCount: members.length, mode: 'team' },
      me: { id: me.id, memberId: me.id, name: me.name, login: me.login, role: me.role, color: me.color },
      members,
      invites: isAdmin ? this.listInvites() : [],
      meta: { demo: false, teamMode: true, serverTime: nowIso() },
    };
  }

  createConversation(actorId, input = {}) {
    const rawSubject = text(input.subject, 'subject', { max: 300, required: false });
    const messageText = text(input.message, 'message', { max: 8000, required: false });
    const rawImages = Array.isArray(input.images) ? input.images : [];
    const sellerNoteText = text(input.sellerNote, 'sellerNote', { max: 8000, required: false });
    const rawNoteImages = Array.isArray(input.sellerNoteImages) ? input.sellerNoteImages : [];
    const images = rawImages.map(item => (typeof item === 'string' ? item : item && item.id)).filter(Boolean);
    const sellerNoteImages = rawNoteImages.map(item => (typeof item === 'string' ? item : item && item.id)).filter(Boolean);
    const orderId = text(input.orderId, 'orderId', { max: 64, required: false });
    const order = orderId ? this.getOrder(orderId) : null;
    if (orderId && !order) throw new HttpError(400, 'VALIDATION', `Order ${orderId} was not found.`);
    const hasMessageContent = Boolean(messageText) || images.length > 0 || Boolean(sellerNoteText) || sellerNoteImages.length > 0;
    const subject = rawSubject || fallbackSubject(messageText);
    const buyerName = text(input.buyerName, 'buyerName', { max: 160, required: false }) || (order ? order.buyerName : '') || 'Customer';
    const buyerEmail = text(input.buyerEmail, 'buyerEmail', { max: 200, required: false }) || (order ? order.buyerEmail : '') || '';
    const channel = CHANNELS.includes(input.channel) ? input.channel : 'email';
    const type = CASE_TYPES.includes(input.type) ? input.type : classifyType(`${subject}\n${messageText}`);
    let priority = PRIORITIES.includes(input.priority) ? input.priority : PRIORITY_BY_TYPE[type] || 'medium';
    if (order && order.status === 'pending') {
      const daysLeft = Math.ceil((new Date(`${order.shipByDate}T00:00:00`).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
      if (daysLeft <= 1) priority = 'high';
    }
    const stamp = nowIso();
    const result = this.tx(() => {
      const id = this.nextPrefixedId('CS', 'conversations');
      this.db.prepare(`INSERT INTO conversations (id, team_id, subject, status, priority, type, channel, buyer_name, buyer_email, order_id, created_by, updated_by, created_at, updated_at, last_message_at, version, tags_json)
        VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '[]')`)
        .run(id, this.teamId, subject, priority, type, channel, buyerName, buyerEmail, orderId, actorId || null, actorId || null, stamp, stamp, hasMessageContent ? stamp : null);
      let message = null;
      if (hasMessageContent) {
        const seq = 1;
        const note = (sellerNoteText || sellerNoteImages.length > 0)
          ? { text: sellerNoteText, ...(sellerNoteImages.length > 0 ? { images: sellerNoteImages } : {}) }
          : null;
        this.db.prepare('INSERT INTO messages (id, seq, conversation_id, team_id, role, author_id, text, images_json, meta_json, seller_note_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(`M-${seq}`, seq, id, this.teamId, 'buyer', actorId || null, messageText, JSON.stringify(images), '{}', note ? JSON.stringify(note) : null, stamp, stamp);
        for (const imageId of images) this.linkAttachment(imageId, id, `M-${seq}`);
        message = { id: `M-${seq}`, role: 'buyer', at: stamp, text: messageText, ...(images.length ? { images } : {}), ...(note ? { sellerNote: note } : {}) };
      }
      this.log(actorId, 'conversation.created', 'conversation', id, `新建客服 ${id}：${subject}`, { subject, type, priority });
      return { id, message };
    });
    this.emit('conversation.created', { conversationId: result.id });
    if (result.message) this.emit('message.added', { conversationId: result.id, messageId: result.message.id });
    return this.getConversation(actorId, result.id);
  }

  updateConversation(actorId, conversationId, input = {}) {
    const row = this.requireConversation(conversationId);
    const existing = this.mapConversationRow(this.db.prepare(`
      SELECT c.*, a.name AS assignee_name, cb.name AS created_by_name, ub.name AS updated_by_name, ab.name AS assigned_by_name
      FROM conversations c LEFT JOIN members a ON a.id = c.assignee_id LEFT JOIN members cb ON cb.id = c.created_by
      LEFT JOIN members ub ON ub.id = c.updated_by LEFT JOIN members ab ON ab.id = c.assigned_by
      WHERE c.id = ? AND c.team_id = ?
    `).get(String(conversationId), this.teamId));
    if (input.version !== undefined && Number(input.version) !== existing.version) {
      throw new HttpError(409, 'CONFLICT', 'Conversation was updated by another member. Refresh and try again.', { conversation: this.buildConversation(conversationId, actorId) });
    }
    const patch = {};
    if (input.status !== undefined) {
      if (!CASE_STATUSES.includes(input.status)) throw new HttpError(400, 'VALIDATION', `status must be one of: ${CASE_STATUSES.join(', ')}.`);
      patch.status = input.status;
    }
    if (input.priority !== undefined) {
      if (!PRIORITIES.includes(input.priority)) throw new HttpError(400, 'VALIDATION', `priority must be one of: ${PRIORITIES.join(', ')}.`);
      patch.priority = input.priority;
    }
    if (input.type !== undefined) {
      if (!CASE_TYPES.includes(input.type)) throw new HttpError(400, 'VALIDATION', `type must be one of: ${CASE_TYPES.join(', ')}.`);
      patch.type = input.type;
    }
    if (input.subject !== undefined) patch.subject = text(input.subject, 'subject', { max: 300 });
    if (input.channel !== undefined) {
      if (!CHANNELS.includes(input.channel)) throw new HttpError(400, 'VALIDATION', `channel must be one of: ${CHANNELS.join(', ')}.`);
      patch.channel = input.channel;
    }
    let buyerName = input.buyerName;
    let buyerEmail = input.buyerEmail;
    if (input.orderId !== undefined) {
      const nextOrderId = text(input.orderId, 'orderId', { max: 64, required: false });
      if (nextOrderId) {
        const order = this.getOrder(nextOrderId);
        if (!order) throw new HttpError(400, 'VALIDATION', `Order ${nextOrderId} was not found.`);
        patch.orderId = nextOrderId;
        if (buyerName === undefined && order.buyerName) buyerName = order.buyerName;
        if (buyerEmail === undefined && order.buyerEmail) buyerEmail = order.buyerEmail;
      } else {
        patch.orderId = '';
      }
    }
    if (buyerName !== undefined) patch.buyerName = text(buyerName, 'buyerName', { max: 160, required: false }) || 'Customer';
    if (buyerEmail !== undefined) patch.buyerEmail = text(buyerEmail, 'buyerEmail', { max: 200, required: false });
    if (input.tags !== undefined) {
      if (!Array.isArray(input.tags)) throw new HttpError(400, 'VALIDATION', 'tags must be an array of strings.');
      patch.tags = input.tags.map(tag => String(tag).trim()).filter(Boolean).slice(0, 12);
    }
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'VALIDATION', 'No updatable fields were provided.');
    const columns = { status: 'status', priority: 'priority', type: 'type', subject: 'subject', channel: 'channel', orderId: 'order_id', buyerName: 'buyer_name', buyerEmail: 'buyer_email' };
    const sets = [];
    const values = [];
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'tags') { sets.push('tags_json = ?'); values.push(JSON.stringify(value)); }
      else { sets.push(`${columns[key]} = ?`); values.push(value); }
    }
    sets.push('version = version + 1', 'updated_by = ?', 'updated_at = ?');
    values.push(actorId || null, nowIso());
    this.tx(() => {
      this.db.prepare(`UPDATE conversations SET ${sets.join(', ')} WHERE id = ? AND team_id = ?`).run(...values, String(conversationId), this.teamId);
      const summary = patch.status ? `手动设置状态为 ${patch.status}` : '更新聊天信息';
      this.log(actorId, 'conversation.updated', 'conversation', conversationId, `修改聊天 ${conversationId}：${summary}`, patch);
    });
    this.emit('conversation.updated', { conversationId, reason: patch.status ? 'status' : 'fields' });
    return this.getConversation(actorId, conversationId);
  }

  batchStatus(actorId, input = {}) {
    if (!Array.isArray(input.ids) || input.ids.length === 0) throw new HttpError(400, 'VALIDATION', 'ids must be a non-empty array of conversation ids.');
    if (!CASE_STATUSES.includes(input.status)) throw new HttpError(400, 'VALIDATION', `status must be one of: ${CASE_STATUSES.join(', ')}.`);
    const ids = [...new Set(input.ids.map(id => String(id || '').trim()).filter(Boolean))];
    const stamp = nowIso();
    this.tx(() => {
      for (const id of ids) {
        this.requireConversation(id);
        this.db.prepare('UPDATE conversations SET status = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND team_id = ?')
          .run(input.status, actorId || null, stamp, id, this.teamId);
        this.log(actorId, 'status.changed', 'conversation', id, `手动设置聊天 ${id} 状态为 ${input.status}`, { status: input.status });
      }
    });
    for (const id of ids) this.emit('status.changed', { conversationId: id, status: input.status });
    return { updated: ids.length, status: input.status, conversations: ids.map(id => this.buildConversation(id, actorId)) };
  }

  nextSeq(conversationId) {
    const row = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM messages WHERE conversation_id = ?').get(String(conversationId));
    return Number(row?.max_seq || 0) + 1;
  }

  insertMessage(conversationId, { role, text: messageText = '', images = [], meta = {}, sellerNote = null, authorId = null, seq = null, at = null }) {
    const number = seq || this.nextSeq(conversationId);
    const id = `M-${number}`;
    const stamp = at || nowIso();
    this.db.prepare('INSERT INTO messages (id, seq, conversation_id, team_id, role, author_id, text, images_json, meta_json, seller_note_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, number, conversationId, this.teamId, role, authorId || null, messageText || '', JSON.stringify(Array.isArray(images) ? images : []), JSON.stringify(meta || {}), sellerNote ? JSON.stringify(sellerNote) : null, stamp, stamp);
    for (const imageId of images || []) this.linkAttachment(imageId, conversationId, id);
    return { id, seq: number, role, at: stamp, text: messageText || '', ...(images && images.length ? { images } : {}), ...(meta && Object.keys(meta).length ? { meta } : {}), ...(sellerNote ? { sellerNote } : {}) };
  }

  addMessage(actorId, conversationId, input = {}) {
    const existing = this.requireConversation(conversationId);
    const rawText = input.message !== undefined ? input.message : input.text;
    const messageText = text(rawText, 'message', { max: 8000, required: false });
    const images = Array.isArray(input.images) ? input.images.map(item => (typeof item === 'string' ? item : item && item.id)).filter(Boolean) : [];
    if (!messageText && images.length === 0) throw new HttpError(400, 'VALIDATION', 'message is required.');
    const sellerNoteText = text(input.sellerNote, 'sellerNote', { max: 8000, required: false });
    const sellerNoteImages = Array.isArray(input.sellerNoteImages) ? input.sellerNoteImages.map(item => (typeof item === 'string' ? item : item && item.id)).filter(Boolean) : [];
    const note = (sellerNoteText || sellerNoteImages.length > 0)
      ? { text: sellerNoteText, ...(sellerNoteImages.length > 0 ? { images: sellerNoteImages } : {}) }
      : null;
    const stamp = nowIso();
    const added = this.tx(() => {
      const message = this.insertMessage(conversationId, { role: 'buyer', text: messageText, images, sellerNote: note, authorId: actorId });
      const updates = ['updated_at = ?', 'last_message_at = ?', 'version = version + 1', 'updated_by = ?'];
      const values = [stamp, stamp, actorId || null];
      if (input.subject !== undefined) {
        const current = String(existing.subject || '');
        const nextSubject = text(input.subject, 'subject', { max: 300, required: false });
        if (nextSubject && (!current || ['新聊天', '新客服', 'New chat'].includes(current))) {
          updates.push('subject = ?');
          values.push(nextSubject);
        }
      }
      if (!existing.type || existing.type === 'other') {
        const detected = classifyType([existing.subject, messageText].join('\n'));
        if (detected !== 'other') { updates.push('type = ?'); values.push(detected); }
      }
      this.db.prepare(`UPDATE conversations SET ${updates.join(', ')} WHERE id = ? AND team_id = ?`).run(...values, String(conversationId), this.teamId);
      this.log(actorId, 'message.added', 'conversation', conversationId, `添加买家消息到聊天 ${conversationId}`);
      return message;
    });
    this.emit('message.added', { conversationId, messageId: added.id });
    return { conversation: this.buildConversation(conversationId, actorId), message: added };
  }

  appendNote(actorId, conversationId, input = {}) {
    const rawNote = input.note !== undefined ? input.note : input.message !== undefined ? input.message : input.text;
    const noteText = text(rawNote, 'note', { max: 8000, required: false });
    const images = Array.isArray(input.images) ? input.images.map(item => (typeof item === 'string' ? item : item && item.id)).filter(Boolean) : [];
    if (!noteText && images.length === 0) throw new HttpError(400, 'VALIDATION', 'The seller note is empty.');
    this.requireConversation(conversationId);
    const stamp = nowIso();
    const attached = this.tx(() => {
      const lastBuyer = this.db.prepare("SELECT * FROM messages WHERE conversation_id = ? AND role = 'buyer' ORDER BY seq DESC LIMIT 1").get(String(conversationId));
      let targetRow = lastBuyer;
      if (!targetRow) {
        this.insertMessage(conversationId, { role: 'buyer', text: '', images: [], authorId: actorId });
        targetRow = this.db.prepare("SELECT * FROM messages WHERE conversation_id = ? AND role = 'buyer' ORDER BY seq DESC LIMIT 1").get(String(conversationId));
      }
      const previous = targetRow.seller_note_json ? parseJson(targetRow.seller_note_json, {}) : {};
      const previousText = typeof previous.text === 'string' ? previous.text : '';
      const previousImages = Array.isArray(previous.images) ? previous.images : [];
      const merged = { text: [previousText.trim(), noteText].filter(Boolean).join('\n'), ...(previousImages.length + images.length > 0 ? { images: [...previousImages, ...images] } : {}) };
      this.db.prepare('UPDATE messages SET seller_note_json = ?, updated_at = ? WHERE conversation_id = ? AND id = ?').run(JSON.stringify(merged), stamp, String(conversationId), targetRow.id);
      this.db.prepare('UPDATE conversations SET updated_at = ?, last_message_at = ?, version = version + 1, updated_by = ? WHERE id = ? AND team_id = ?')
        .run(stamp, stamp, actorId || null, String(conversationId), this.teamId);
      this.log(actorId, 'note.added', 'conversation', conversationId, `添加客服说明到聊天 ${conversationId}`);
      return this.db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND id = ?').get(String(conversationId), targetRow.id);
    });
    this.emit('message.updated', { conversationId, messageId: attached.id });
    return { conversation: this.buildConversation(conversationId, actorId), message: this.mapMessageRow(attached) };
  }

  addReply(actorId, conversationId, input = {}) {
    const existing = this.requireConversation(conversationId);
    const messageText = text(input.text, 'text', { max: 12000 });
    const baseVersion = input.baseVersion === undefined || input.baseVersion === null ? null : Number(input.baseVersion);
    if (baseVersion !== null && baseVersion !== existing.version) {
      throw new HttpError(409, 'CONFLICT', '有先到的回复，请查看最新内容后重试。', { conversation: this.buildConversation(conversationId, actorId), latestVersion: existing.version });
    }
    const meta = input.meta && typeof input.meta === 'object' ? input.meta : {};
    const messageId = text(input.messageId, 'messageId', { max: 80, required: false });
    const stamp = nowIso();
    const result = this.tx(() => {
      let message;
      if (messageId) {
        const target = this.db.prepare("SELECT * FROM messages WHERE conversation_id = ? AND id = ? AND role = 'seller'").get(String(conversationId), messageId);
        if (!target) throw new HttpError(404, 'NOT_FOUND', 'Message was not found.');
        this.db.prepare('UPDATE messages SET text = ?, meta_json = ?, updated_at = ? WHERE conversation_id = ? AND id = ?')
          .run(messageText, JSON.stringify({ ...parseJson(target.meta_json, {}), ...meta, edited: true }), stamp, String(conversationId), messageId);
        message = this.db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND id = ?').get(String(conversationId), messageId);
      } else {
        message = this.insertMessage(conversationId, { role: 'seller', text: messageText, meta, authorId: actorId });
      }
      this.db.prepare('UPDATE conversations SET updated_at = ?, last_message_at = ?, version = version + 1, updated_by = ? WHERE id = ? AND team_id = ?')
        .run(stamp, stamp, actorId || null, String(conversationId), this.teamId);
      const isAi = meta.source === 'ai' || meta.source === 'template' || meta.generatedByModel === true;
      this.log(actorId, isAi ? 'reply.generated' : 'reply.added', 'conversation', conversationId,
        isAi ? `AI 回复已写入聊天 ${conversationId}` : `人工回复已写入聊天 ${conversationId}`,
        { messageId: message.id, model: meta.model || null, template: meta.template || null });
      const stored = this.db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND id = ?').get(String(conversationId), message.id);
      return this.mapMessageRow(stored);
    });
    this.emit('reply.added', { conversationId, messageId: result.id });
    return { conversation: this.buildConversation(conversationId, actorId), message: result };
  }

  assignConversation(actorId, conversationId, input = {}) {
    const existing = this.mapConversationRow(this.db.prepare('SELECT * FROM conversations WHERE id = ? AND team_id = ?').get(String(conversationId), this.teamId) || {});
    if (!existing || !existing.id) throw new HttpError(404, 'NOT_FOUND', `Conversation ${conversationId} was not found.`);
    if (input.version !== undefined && Number(input.version) !== existing.version) {
      throw new HttpError(409, 'CONFLICT', 'Conversation was updated by another member. Refresh and try again.', { conversation: this.buildConversation(conversationId, actorId) });
    }
    let assigneeId = null;
    if (input.claim === true) assigneeId = actorId;
    else if (input.assigneeId === null || input.assigneeId === '' || input.release === true) assigneeId = null;
    else if (input.assigneeId !== undefined) {
      const member = this.getMember(input.assigneeId);
      if (!member || member.status !== 'active') throw new HttpError(400, 'VALIDATION', 'Assignee was not found.');
      assigneeId = member.id;
    } else {
      throw new HttpError(400, 'VALIDATION', 'assigneeId, claim or release is required.');
    }
    const stamp = nowIso();
    this.db.prepare('UPDATE conversations SET assignee_id = ?, assigned_by = ?, assigned_at = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND team_id = ?')
      .run(assigneeId, assigneeId ? actorId || null : null, assigneeId ? stamp : null, actorId || null, stamp, String(conversationId), this.teamId);
    const name = assigneeId ? this.getMember(assigneeId)?.name || assigneeId : '';
    this.log(actorId, 'assignee.changed', 'conversation', conversationId,
      assigneeId ? `将聊天 ${conversationId} 分配给 ${name}` : `释放聊天 ${conversationId} 的负责人`,
      { assigneeId, assigneeName: name });
    this.emit('assignee.changed', { conversationId, assigneeId });
    return { conversation: this.buildConversation(conversationId, actorId) };
  }

  markRead(actorId, conversationId, upToSeq) {
    this.requireConversation(conversationId);
    const maxSeq = Number(this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM messages WHERE conversation_id = ?').get(String(conversationId))?.m || 0);
    const target = upToSeq === undefined || upToSeq === null ? maxSeq : Math.min(Math.max(Number(upToSeq) || 0, 0), maxSeq);
    this.db.prepare('INSERT INTO conversation_reads (conversation_id, member_id, last_read_seq) VALUES (?, ?, ?) ON CONFLICT(conversation_id, member_id) DO UPDATE SET last_read_seq = MAX(last_read_seq, excluded.last_read_seq)')
      .run(String(conversationId), actorId, target);
    return { conversationId, lastReadSeq: target };
  }

  // ---------- templates / knowledge ----------
  saveTemplate(actorId, input = {}, { isAdmin = false } = {}) {
    const name = text(input.name, 'name', { max: 160 });
    const category = text(input.category, 'category', { max: 80, required: false }) || '';
    const subject = text(input.subject, 'subject', { max: 400 });
    const body = text(input.body, 'body', { max: 16000 });
    const id = text(input.id, 'id', { max: 64, required: false });
    const stamp = nowIso();
    const status = isAdmin ? 'published' : 'pending';
    const result = this.tx(() => {
      let savedId = id;
      if (id) {
        const target = this.db.prepare('SELECT * FROM templates WHERE id = ? AND team_id = ?').get(id, this.teamId);
        if (!target) throw new HttpError(404, 'NOT_FOUND', `Template ${id} was not found.`);
        this.db.prepare('UPDATE templates SET name = ?, category = ?, subject = ?, body = ?, status = ?, updated_by = ?, version = version + 1, review_note = ?, updated_at = ? WHERE id = ? AND team_id = ?')
          .run(name, category, subject, body, status, actorId || null, isAdmin ? '' : '待管理员审核', stamp, id, this.teamId);
      } else {
        savedId = this.nextPrefixedId('TPL', 'templates');
        const key = text(input.key, 'key', { max: 80, required: false }) || `custom-${Date.now()}`;
        this.db.prepare('INSERT INTO templates (id, team_id, key, name, category, subject, body, status, created_by, updated_by, version, review_note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)')
          .run(savedId, this.teamId, key, name, category, subject, body, status, actorId || null, actorId || null, isAdmin ? '' : '待管理员审核', stamp, stamp);
      }
      this.log(actorId, 'template.saved', 'template', savedId, isAdmin ? `保存回复模板 ${name}` : `提交回复模板建议 ${name}`, { status });
      return this.db.prepare('SELECT * FROM templates WHERE id = ?').get(savedId);
    });
    this.emit('template.updated', { templateId: result.id, status });
    return { template: this.mapTemplate(result) };
  }

  reviewTemplate(actorId, id, action, note = '') {
    if (!['approve', 'reject'].includes(action)) throw new HttpError(400, 'VALIDATION', 'action must be approve or reject.');
    const row = this.db.prepare('SELECT * FROM templates WHERE id = ? AND team_id = ?').get(String(id), this.teamId);
    if (!row) throw new HttpError(404, 'NOT_FOUND', `Template ${id} was not found.`);
    const status = action === 'approve' ? 'published' : 'rejected';
    const cleanNote = text(note, 'note', { max: 500, required: false });
    this.db.prepare('UPDATE templates SET status = ?, review_note = ?, updated_by = ?, version = version + 1, updated_at = ? WHERE id = ? AND team_id = ?')
      .run(status, cleanNote, actorId || null, nowIso(), String(id), this.teamId);
    this.log(actorId, action === 'approve' ? 'template.approved' : 'template.rejected', 'template', id, action === 'approve' ? `审核通过回复模板 ${row.name}` : `驳回回复模板 ${row.name}`, { reviewNote: cleanNote });
    this.emit('template.updated', { templateId: String(id), status });
    return { template: this.mapTemplate(this.db.prepare('SELECT * FROM templates WHERE id = ?').get(String(id))) };
  }

  deleteTemplate(actorId, id, { isAdmin = false } = {}) {
    const row = this.db.prepare('SELECT * FROM templates WHERE id = ? AND team_id = ?').get(String(id), this.teamId);
    if (!row) throw new HttpError(404, 'NOT_FOUND', `Template ${id} was not found.`);
    if (!isAdmin && !(row.status !== 'published' && row.updated_by === actorId)) throw new HttpError(403, 'FORBIDDEN', 'Only admins can delete published templates.');
    this.db.prepare('DELETE FROM templates WHERE id = ? AND team_id = ?').run(String(id), this.teamId);
    this.log(actorId, 'template.deleted', 'template', id, `删除回复模板 ${row.name}`);
    this.emit('template.deleted', { templateId: String(id) });
    return { deleted: String(id) };
  }

  saveKnowledge(actorId, input = {}, { isAdmin = false } = {}) {
    const title = text(input.title, 'title', { max: 240 });
    const category = text(input.category, 'category', { max: 80, required: false }) || '';
    const content = text(input.content, 'content', { max: 20000 });
    let keywords = [];
    if (Array.isArray(input.keywords)) keywords = input.keywords.map(k => String(k).trim()).filter(Boolean);
    else if (typeof input.keywords === 'string') keywords = input.keywords.split(/[,，\n]/).map(k => k.trim()).filter(Boolean);
    keywords = keywords.slice(0, 30);
    const id = text(input.id, 'id', { max: 64, required: false });
    const stamp = nowIso();
    const status = isAdmin ? 'published' : 'pending';
    const result = this.tx(() => {
      let savedId = id;
      if (id) {
        const target = this.db.prepare('SELECT * FROM knowledge WHERE id = ? AND team_id = ?').get(id, this.teamId);
        if (!target) throw new HttpError(404, 'NOT_FOUND', `Knowledge entry ${id} was not found.`);
        this.db.prepare('UPDATE knowledge SET title = ?, category = ?, content = ?, keywords_json = ?, status = ?, updated_by = ?, version = version + 1, review_note = ?, updated_at = ? WHERE id = ? AND team_id = ?')
          .run(title, category, content, JSON.stringify(keywords), status, actorId || null, isAdmin ? '' : '待管理员审核', stamp, id, this.teamId);
      } else {
        savedId = this.nextPrefixedId('KB', 'knowledge');
        this.db.prepare('INSERT INTO knowledge (id, team_id, title, category, content, keywords_json, status, created_by, updated_by, version, review_note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)')
          .run(savedId, this.teamId, title, category, content, JSON.stringify(keywords), status, actorId || null, actorId || null, isAdmin ? '' : '待管理员审核', stamp, stamp);
      }
      this.log(actorId, 'knowledge.saved', 'knowledge', savedId, isAdmin ? `保存知识库条目 ${title}` : `提交知识库建议 ${title}`, { status });
      return this.db.prepare('SELECT * FROM knowledge WHERE id = ?').get(savedId);
    });
    this.emit('knowledge.updated', { entryId: result.id, status });
    return { entry: this.mapKnowledge(result) };
  }

  reviewKnowledge(actorId, id, action, note = '') {
    if (!['approve', 'reject'].includes(action)) throw new HttpError(400, 'VALIDATION', 'action must be approve or reject.');
    const row = this.db.prepare('SELECT * FROM knowledge WHERE id = ? AND team_id = ?').get(String(id), this.teamId);
    if (!row) throw new HttpError(404, 'NOT_FOUND', `Knowledge entry ${id} was not found.`);
    const status = action === 'approve' ? 'published' : 'rejected';
    const cleanNote = text(note, 'note', { max: 500, required: false });
    this.db.prepare('UPDATE knowledge SET status = ?, review_note = ?, updated_by = ?, version = version + 1, updated_at = ? WHERE id = ? AND team_id = ?')
      .run(status, cleanNote, actorId || null, nowIso(), String(id), this.teamId);
    this.log(actorId, action === 'approve' ? 'knowledge.approved' : 'knowledge.rejected', 'knowledge', id, action === 'approve' ? `审核通过知识库 ${row.title}` : `驳回知识库 ${row.title}`, { reviewNote: cleanNote });
    this.emit('knowledge.updated', { entryId: String(id), status });
    return { entry: this.mapKnowledge(this.db.prepare('SELECT * FROM knowledge WHERE id = ?').get(String(id))) };
  }

  deleteKnowledge(actorId, id, { isAdmin = false } = {}) {
    const row = this.db.prepare('SELECT * FROM knowledge WHERE id = ? AND team_id = ?').get(String(id), this.teamId);
    if (!row) throw new HttpError(404, 'NOT_FOUND', `Knowledge entry ${id} was not found.`);
    if (!isAdmin && !(row.status !== 'published' && row.updated_by === actorId)) throw new HttpError(403, 'FORBIDDEN', 'Only admins can delete published knowledge entries.');
    this.db.prepare('DELETE FROM knowledge WHERE id = ? AND team_id = ?').run(String(id), this.teamId);
    this.log(actorId, 'knowledge.deleted', 'knowledge', id, `删除知识库条目 ${row.title}`);
    this.emit('knowledge.deleted', { entryId: String(id) });
    return { deleted: String(id) };
  }

  // ---------- import ----------
  importState(actorId, state, { force = false } = {}) {
    if (!state || typeof state !== 'object') throw new HttpError(400, 'VALIDATION', 'state must be a JSON object.');
    const existingCount = this.db.prepare('SELECT COUNT(*) AS n FROM conversations WHERE team_id = ?').get(this.teamId).n;
    const incomingConversations = Array.isArray(state.conversations) ? state.conversations.length : 0;
    if (existingCount > 0 && incomingConversations > 0 && !force) {
      throw new HttpError(409, 'NOT_EMPTY', 'Team already has conversation data. Pass force=true to replace it.', { conversations: existingCount });
    }
    const imageMap = new Map();
    const attachments = Array.isArray(state.attachments) ? state.attachments : [];
    for (const item of attachments) {
      if (!item || !item.id) continue;
      try {
        const saved = this.saveAttachment(actorId, { name: item.name || item.id, mediaType: item.mediaType, data: item.data });
        imageMap.set(String(item.id), saved.id);
      } catch { /* skip bad local image */ }
    }
    const remapImages = list => (Array.isArray(list) ? list : []).map(item => {
      const id = typeof item === 'string' ? item : item && typeof item === 'object' ? item.id : null;
      if (!id) return null;
      const mapped = imageMap.get(String(id));
      if (mapped) return mapped;
      if (typeof id === 'string' && id.startsWith('att-')) return id;
      return null;
    }).filter(Boolean);
    const now = nowIso();
    const counts = { conversations: 0, orders: 0, templates: 0, knowledge: 0 };
    this.tx(() => {
      if (force) {
        this.db.prepare('DELETE FROM messages').run();
        this.db.prepare('DELETE FROM conversation_reads').run();
        this.db.prepare('DELETE FROM conversations WHERE team_id = ?').run(this.teamId);
        this.db.prepare('DELETE FROM orders WHERE team_id = ?').run(this.teamId);
        this.db.prepare('DELETE FROM templates WHERE team_id = ?').run(this.teamId);
        this.db.prepare('DELETE FROM knowledge WHERE team_id = ?').run(this.teamId);
      }
      const settings = state.settings && typeof state.settings === 'object' ? state.settings : null;
      if (settings) {
        const merged = { ...this.getSettings(), ...settings };
        this.db.prepare('UPDATE settings SET data_json = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE team_id = ?').run(JSON.stringify(merged), actorId || null, now, this.teamId);
      }
      for (const order of Array.isArray(state.orders) ? state.orders : []) {
        if (!order || !order.id) continue;
        this.db.prepare(`INSERT INTO orders (id, team_id, asin, sku, title, buyer_name, buyer_email, quantity, price, currency, purchase_date, ship_by_date, carrier, tracking_number, status, note, version, updated_by, updated_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET asin=excluded.asin, sku=excluded.sku, title=excluded.title, buyer_name=excluded.buyer_name, buyer_email=excluded.buyer_email, quantity=excluded.quantity, price=excluded.price, currency=excluded.currency, purchase_date=excluded.purchase_date, ship_by_date=excluded.ship_by_date, carrier=excluded.carrier, tracking_number=excluded.tracking_number, status=excluded.status, note=excluded.note, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
          .run(String(order.id), this.teamId, String(order.asin || ''), String(order.sku || ''), String(order.title || ''), String(order.buyerName || ''), String(order.buyerEmail || ''), Number(order.quantity || 1), Number(order.price || 0), String(order.currency || 'USD'), String(order.purchaseDate || ''), String(order.shipByDate || ''), String(order.carrier || ''), String(order.trackingNumber || ''), ORDER_STATUSES.includes(order.status) ? order.status : 'pending', String(order.note || ''), actorId || null, now, now);
        counts.orders += 1;
      }
      for (const template of Array.isArray(state.templates) ? state.templates : []) {
        if (!template || !template.id) continue;
        this.db.prepare(`INSERT INTO templates (id, team_id, key, name, category, subject, body, status, created_by, updated_by, version, review_note, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, 1, '', ?, ?) ON CONFLICT(id) DO UPDATE SET key=excluded.key, name=excluded.name, category=excluded.category, subject=excluded.subject, body=excluded.body, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
          .run(String(template.id), this.teamId, String(template.key || `custom-${Date.now()}`), String(template.name || ''), String(template.category || ''), String(template.subject || ''), String(template.body || ''), actorId || null, actorId || null, now, now);
        counts.templates += 1;
      }
      for (const entry of Array.isArray(state.knowledge) ? state.knowledge : []) {
        if (!entry || !entry.id) continue;
        this.db.prepare(`INSERT INTO knowledge (id, team_id, title, category, content, keywords_json, status, created_by, updated_by, version, review_note, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 'published', ?, ?, 1, '', ?, ?) ON CONFLICT(id) DO UPDATE SET title=excluded.title, category=excluded.category, content=excluded.content, keywords_json=excluded.keywords_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
          .run(String(entry.id), this.teamId, String(entry.title || ''), String(entry.category || ''), String(entry.content || ''), JSON.stringify(Array.isArray(entry.keywords) ? entry.keywords : []), actorId || null, actorId || null, now, now);
        counts.knowledge += 1;
      }
      for (const conv of Array.isArray(state.conversations) ? state.conversations : []) {
        if (!conv || !conv.id) continue;
        const id = String(conv.id);
        const createdAt = conv.createdAt || now;
        const updatedAt = conv.updatedAt || createdAt;
        const tags = Array.isArray(conv.tags) ? conv.tags : [];
        const messages = Array.isArray(conv.messages) ? conv.messages : [];
        const lastAt = messages.length ? (messages[messages.length - 1].at || updatedAt) : null;
        this.db.prepare(`INSERT INTO conversations (id, team_id, subject, status, priority, type, channel, buyer_name, buyer_email, order_id, created_by, updated_by, created_at, updated_at, last_message_at, version, tags_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?) ON CONFLICT(id) DO UPDATE SET subject=excluded.subject, status=excluded.status, priority=excluded.priority, type=excluded.type, channel=excluded.channel, buyer_name=excluded.buyer_name, buyer_email=excluded.buyer_email, order_id=excluded.order_id, updated_by=excluded.updated_by, updated_at=excluded.updated_at, last_message_at=excluded.last_message_at, tags_json=excluded.tags_json`)
          .run(id, this.teamId, String(conv.subject || ''), CASE_STATUSES.includes(conv.status) ? conv.status : 'open', PRIORITIES.includes(conv.priority) ? conv.priority : 'medium', CASE_TYPES.includes(conv.type) ? conv.type : 'other', CHANNELS.includes(conv.channel) ? conv.channel : 'email', String(conv.buyerName || 'Customer'), String(conv.buyerEmail || ''), String(conv.orderId || ''), actorId || null, actorId || null, createdAt, updatedAt, lastAt, JSON.stringify(tags));
        this.db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
        let seq = 0;
        for (const message of messages) {
          if (!message || !['buyer', 'seller'].includes(message.role)) continue;
          seq += 1;
          const images = remapImages(message.images);
          const note = message.sellerNote && typeof message.sellerNote === 'object'
            ? { ...(message.sellerNote.text ? { text: String(message.sellerNote.text) } : {}), ...(remapImages(message.sellerNote.images).length ? { images: remapImages(message.sellerNote.images) } : {}) }
            : null;
          const meta = message.meta && typeof message.meta === 'object' ? message.meta : {};
          this.db.prepare('INSERT INTO messages (id, seq, conversation_id, team_id, role, author_id, text, images_json, meta_json, seller_note_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(`M-${seq}`, seq, id, this.teamId, message.role, message.role === 'buyer' ? null : actorId || null, String(message.text || ''), JSON.stringify(images), JSON.stringify(meta), note && (note.text || note.images) ? JSON.stringify(note) : null, message.at || createdAt, message.at || createdAt);
        }
        counts.conversations += 1;
      }
      this.log(actorId, 'state.imported', 'team', 'state', `导入本机数据：${counts.conversations} 个客服、${counts.orders} 个订单、${counts.templates} 个模板、${counts.knowledge} 条知识库`, counts);
    });
    this.emit('state.imported', counts);
    return counts;
  }
}
