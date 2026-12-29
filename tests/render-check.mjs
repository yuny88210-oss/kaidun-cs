// Offline render harness: executes client.js with a tiny React-compatible renderer
// to surface runtime errors (undefined identifiers, bad hook usage, etc.).
// It renders the app with the seeded state and simulates a few clicks (nav tabs,
// selecting a chat/order, creating a chat, regenerating and sending a reply).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientPath = path.join(here, '..', 'client.js');
const statePath = 'C:/Users/Administrator/.dsh/profiles/desktop/data/kaidun-cs/state.json';

let captured = null;
const windowStub = { __ModuleLoader__: { load(spec) { captured = spec; } }, confirm: () => true, addEventListener() {}, removeEventListener() {} };
const documentStub = {
  activeElement: null,
  body: { appendChild() {}, removeChild() {} },
  createElement() { return { style: {}, setAttribute() {}, select() {}, focus() {} }; },
  addEventListener() {},
  removeEventListener() {},
  execCommand() { return true; },
};
const rawState = JSON.parse(await fs.readFile(statePath, 'utf8'));
const stateData = {
  ...rawState,
  conversations: Array.isArray(rawState.conversations) ? rawState.conversations : (Array.isArray(rawState.cases) ? rawState.cases : []),
};
// Add a synthetic long conversation with an AI reply so the chat UI
// (chat bubbles, composer and send button) is exercised without touching
// the real data file.
if (stateData.conversations.length > 0) {
  const first = stateData.conversations[0];
  stateData.conversations = [
    {
      ...first,
      status: 'open',
      messages: [
        { id: 'm-buyer-1', role: 'buyer', at: '2026-12-24T22:30:00.000Z', text: 'My package arrived damaged.', sellerNote: { text: 'Buyer already sent photos.' } },
        { id: 'm-seller-1', role: 'seller', at: '2026-12-24T22:31:00.000Z', text: 'We are sorry about the damage.', meta: { draft: false } },
        { id: 'm-buyer-2', role: 'buyer', at: '2026-12-24T22:35:00.000Z', text: 'Is the replacement shipped yet?' },
        {
          id: 'm-draft-1',
          role: 'seller',
          at: '2026-12-24T22:36:00.000Z',
          text: 'Dear Customer, your replacement ships today.',
          meta: {
            draft: true,
            generatedByModel: true,
            model: 'deepseek-account/deepseek-flash',
            template: { id: 'TPL-1001', name: 'Damaged item — free replacement' },
            knowledge: [{ id: 'KB-1001', title: 'Damage claims' }],
          },
        },
      ],
    },
    ...stateData.conversations.slice(1),
  ];
}

const instances = new Map();
let pendingRender = false;
let current = null;
let hookIndex = 0;
const fragment = Symbol('Fragment');

function useState(initial) {
  const inst = current;
  const i = hookIndex++;
  if (!(i in inst.hooks)) inst.hooks[i] = typeof initial === 'function' ? initial() : initial;
  const set = value => {
    const next = typeof value === 'function' ? value(inst.hooks[i]) : value;
    if (Object.is(next, inst.hooks[i])) return;
    inst.hooks[i] = next;
    pendingRender = true;
  };
  return [inst.hooks[i], set];
}
function useEffect(fn, deps) {
  const inst = current;
  const i = hookIndex++;
  const prev = inst.hooks[i];
  const changed = !prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((d, idx) => !Object.is(d, prev.deps[idx]));
  if (changed) inst.hooks[i] = { deps, cleanup: prev ? prev.cleanup : undefined, pending: fn };
}
function useMemo(fn, deps) {
  const inst = current;
  const i = hookIndex++;
  const prev = inst.hooks[i];
  const changed = !prev || !deps || deps.length !== prev.deps.length || deps.some((d, idx) => !Object.is(d, prev.deps[idx]));
  if (changed) inst.hooks[i] = { deps, value: fn() };
  return inst.hooks[i].value;
}
function useRef(initial) {
  const inst = current;
  const i = hookIndex++;
  if (!(i in inst.hooks)) inst.hooks[i] = { current: initial };
  return inst.hooks[i];
}
const React = {
  createElement(type, props, ...children) {
    const merged = { ...(props || {}) };
    if (children.length > 0) merged.children = children.length === 1 ? children[0] : children;
    return { type, props: merged };
  },
  Fragment: fragment,
  useState,
  useEffect,
  useMemo,
  useRef,
};

const errors = [];
let clickables = [];
let inputs = [];

function textOf(node) {
  if (node === null || node === undefined || node === false || node === true) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object') return textOf(node.props && node.props.children);
  return '';
}

function renderNode(node, pathKey) {
  if (node === null || node === undefined || node === false || node === true) return;
  if (typeof node === 'string' || typeof node === 'number') return;
  if (Array.isArray(node)) { node.forEach((child, idx) => renderNode(child, `${pathKey}/${idx}`)); return; }
  const { type, props } = node;
  if (type === fragment) { renderNode(props.children, `${pathKey}/frag`); return; }
  if (typeof type === 'function') {
    const key = `${pathKey}:${type.name || 'anon'}`;
    let inst = instances.get(key);
    if (!inst) { inst = { hooks: [] }; instances.set(key, inst); }
    const prevCurrent = current;
    const prevIndex = hookIndex;
    current = inst;
    hookIndex = 0;
    let out;
    try {
      out = type(props);
    } catch (error) {
      errors.push(`Render error in ${type.name || 'anonymous'}: ${error && error.stack ? error.stack : error}`);
      current = prevCurrent;
      hookIndex = prevIndex;
      return;
    }
    renderNode(out, `${pathKey}/${type.name || 'anon'}`);
    for (const h of inst.hooks) {
      if (h && h.pending) {
        const fn = h.pending;
        h.pending = undefined;
        try { const c = fn(); if (typeof c === 'function') h.cleanup = c; } catch (e) {
          errors.push(`Effect error in ${type.name}: ${e && e.stack ? e.stack : e}`);
        }
      }
    }
    current = prevCurrent;
    hookIndex = prevIndex;
    return;
  }
  if (typeof type === 'string') {
    if (typeof props.onClick === 'function') clickables.push({ tag: type, text: textOf(props.children), props });
    if (typeof props.onChange === 'function') inputs.push({ tag: type, text: textOf(props.children), props });
    renderNode(props && props.children, `${pathKey}/${type}`);
  }
}

globalThis.fetch = async url => {
  if (String(url).endsWith('/state')) return { ok: true, status: 200, json: async () => ({ ok: true, data: stateData }) };
  return { ok: false, status: 404, json: async () => ({ ok: false, error: 'not found' }) };
};
const src = await fs.readFile(clientPath, 'utf8');
new Function('window', 'document', 'navigator', 'fetch', src)(windowStub, documentStub, { clipboard: undefined }, globalThis.fetch);

const registrations = new Map();
const ctx = {
  effect(fn) { const dispose = fn(); return () => { if (typeof dispose === 'function') dispose(); }; },
  locale: { register() { return () => {}; }, bind() { return (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key); } },
  slots: {
    inject(name, cb) { return cb(); },
    register(meta, component) { registrations.set(`${meta.name}:${meta.key || meta.id}`, { meta, component }); return () => registrations.delete(`${meta.name}:${meta.key || meta.id}`); },
  },
  layout: { selectPanel() {}, panelInfo: { getSnapshot: () => ({ activePanelId: 'kaidun-cs' }) } },
};
const plugin = captured.factory(id => { if (id === 'react') return React; throw new Error(`unexpected require ${id}`); });
plugin.apply(ctx);
console.log('registered:', [...registrations.keys()].join(', '));
const main = registrations.get('main:kaidun-cs');
if (!main) throw new Error('main panel not registered');
const t = (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key);
const injected = main.meta.inject ? main.meta.inject() : {};
const props = { ...injected, t };

function renderOnce(label) {
  pendingRender = false;
  clickables = [];
  inputs = [];
  errors.length = 0;
  renderNode(React.createElement(main.component, props), 'root');
  const errs = errors.slice();
  console.log(`${label}: rendered, clickables=${clickables.length}, errors=${errs.length}`);
  if (errs.length > 0) {
    for (const e of errs) console.error(e);
    process.exit(1);
  }
}

async function click(substring, label, occurrence = 0) {
  let matches = clickables.filter(item => item.text.includes(substring));
  if (matches.length === 0) {
    console.log(`  (no clickable containing "${substring}" for ${label})`);
    return false;
  }
  const target = matches[Math.min(occurrence, matches.length - 1)];
  try {
    target.props.onClick({ target: { value: '', checked: false }, preventDefault() {}, stopPropagation() {} });
  } catch (error) {
    console.error(`Click error for ${label} ("${substring}"):`, error && error.stack ? error.stack : error);
    process.exit(1);
  }
  await new Promise(resolve => setTimeout(resolve, 60));
  renderOnce(label);
  return true;
}

renderOnce('initial');
await new Promise(resolve => setTimeout(resolve, 100));
renderOnce('after fetch');

// search matches message content, including AI replies
const searchInput = inputs.find(item => item.tag === 'input' && item.props['aria-label'] === 'cases.search');
if (!searchInput) throw new Error('search input not rendered');
searchInput.props.onChange({ target: { value: 'replacement ships today' } });
await new Promise(resolve => setTimeout(resolve, 60));
renderOnce('search AI reply text');
if (!clickables.some(item => item.text.includes('cases.searchMatch'))) throw new Error('search did not match message content');
const clearSearchInput = inputs.find(item => item.tag === 'input' && item.props['aria-label'] === 'cases.search');
clearSearchInput.props.onChange({ target: { value: '' } });
await new Promise(resolve => setTimeout(resolve, 60));
renderOnce('clear search');

await click('Tracking has not updated', 'select conversation CS-1001');
await click('nav.orders', 'orders tab');
await click('Anker', 'select an order');
await click('nav.templates', 'templates tab');
await click('nav.knowledge', 'knowledge tab');
await click('nav.settings', 'settings tab');
await click('nav.dashboard', 'back to workbench');
await click('cases.new', 'new chat button (no dialog, POST stub 404)');
const sendButton = clickables.filter(item => item.text === 'cases.send')[0];
if (!sendButton) throw new Error('send button not rendered');
sendButton.props.onClick({ preventDefault() {}, stopPropagation() {} });
await new Promise(resolve => setTimeout(resolve, 80));
renderOnce('send message (stub 404)');

// team-mode rendering: settings panel with a logged-in admin session, members,
// invites and an assigned/unread conversation.
stateData.meta = {
  ...(stateData.meta || {}),
  mode: 'team',
  teamConfig: { mode: 'team', serverUrl: 'http://127.0.0.1:8787' },
  session: {
    loggedIn: true,
    serverUrl: 'http://127.0.0.1:8787',
    member: { id: 'M-1001', name: 'Admin', login: 'admin', role: 'admin' },
    team: { name: 'Test Team' },
  },
};
stateData.team = { name: 'Test Team', createdAt: '2026-12-24T00:00:00.000Z' };
stateData.me = { id: 'M-1001', name: 'Admin', login: 'admin', role: 'admin' };
stateData.members = [
  { id: 'M-1001', name: 'Admin', login: 'admin', role: 'admin', disabled: false, createdAt: '2026-12-24T00:00:00.000Z' },
  { id: 'M-1002', name: 'Agent One', login: 'agent1', role: 'agent', disabled: false, createdAt: '2026-12-24T00:00:00.000Z' },
];
stateData.invites = [{ id: 'inv-1', code: 'ABCD1234', role: 'agent', createdBy: 'M-1001', createdAt: '2026-12-24T00:00:00.000Z', expiresAt: '2026-12-25T00:00:00.000Z', status: 'active' }];
stateData.conversations = stateData.conversations.map((item, idx) => (idx === 0 ? { ...item, assigneeId: 'M-1002', assigneeName: 'Agent One', unreadCount: 1 } : item));
await click('nav.settings', 'settings tab (team mode)');
await click('team.importForce', 'team overwrite import button');
await click('common.cancel', 'cancel overwrite import');
await click('nav.dashboard', 'back to workbench (team mode)');

console.log('render-check OK');
process.exit(0);
