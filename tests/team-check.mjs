// Integration check: the Kaidun plugin host half talking to a real team server
// (in-process, ephemeral data root) through the team bridge.
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { promises as fs, mkdtempSync, rmSync } from 'node:fs'
import { loadConfig, ensureDirs } from '../server/src/config.js'
import { createLogger } from '../server/src/logger.js'
import { openDatabase, TeamStore } from '../server/src/store.js'
import { createApp } from '../server/src/app.js'

const pluginDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kaidun-team-plugin-'))
process.env.KAIDUN_CS_DATA_DIR = pluginDataDir

const { apply } = await import('../index.js')

// ---- ephemeral team server ----
const serverRoot = mkdtempSync(path.join(os.tmpdir(), 'kaidun-team-server-'))
const teamConfig = loadConfig({}, {
  root: serverRoot,
  host: '127.0.0.1',
  port: 0,
  bootstrapToken: 'test-bootstrap-token',
  teamName: 'Test Team',
  backupTime: '02:30',
})
ensureDirs(teamConfig)
const teamLogger = createLogger(teamConfig.logDir, { quiet: true })
const db = openDatabase(teamConfig.dbFile)
const store = new TeamStore(db, teamConfig)
store.ensureTeam('Test Team')
const { server: teamServer, hub } = createApp({ store, config: teamConfig, logger: teamLogger })
await new Promise(resolve => teamServer.listen(0, '127.0.0.1', resolve))
const teamBase = `http://127.0.0.1:${teamServer.address().port}`

// ---- plugin host on a fake Cordis context ----
const tools = new Map()
let route = null
const llm = {
  listProviders: () => [{ id: 'deepseek-account' }],
  listModels: async () => [{ id: 'deepseek-flash', inputModalities: ['text'] }],
  prepareCall: async config => ({
    config: { provider: config.provider, model: config.model, maxTokens: 512 },
    stream: () => (async function* () {
      yield { type: 'text-delta', text: 'Dear Customer, thank you for reaching out.' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    })(),
  }),
}
const services = {
  attachments: { saveImage: async input => ({ attachmentId: 'att-1', mediaType: input.mediaType, bytes: input.data.length, width: 1, height: 1, name: input.name }) },
  llm,
  agentDefaultModel: { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) },
}
const ctx = {
  tools: { register: tool => { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
  effect: fn => { fn() },
  inject: (_names, callback) => callback({
    webServer: { register: registered => { route = registered; return () => { route = null } } },
    effect: fn => { fn() },
  }),
  get: name => services[name],
  logger: { debug() {}, info() {}, warn() {} },
}
apply(ctx, {})

const pluginServer = http.createServer((req, res) => {
  if (!route) { res.writeHead(503); res.end('route not registered'); return }
  route.handler(req, res)
})
await new Promise(resolve => pluginServer.listen(0, '127.0.0.1', resolve))
const pluginBase = `http://127.0.0.1:${pluginServer.address().port}${route.path}`

async function getState() {
  const response = await fetch(`${pluginBase}/state`)
  const json = await response.json()
  assert.equal(response.status, 200)
  assert.equal(json.ok, true)
  return json.data
}
async function action(name, payload) {
  const response = await fetch(`${pluginBase}/action`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: name, payload }),
  })
  const json = await response.json()
  return { status: response.status, json }
}
let passed = 0
function check(label, condition) {
  assert.ok(condition, label)
  passed += 1
  console.log(`ok ${passed} - ${label}`)
}

try {
  // local mode first
  let state = await getState()
  check('starts in local mode with seeded chats', state.meta.mode === 'local' && state.conversations.length === 5)
  check('local state has no team session', state.meta.session === null)

  // configure team mode
  let res = await action('team.configure', { mode: 'team', serverUrl: teamBase })
  check('team.configure switches to team mode', res.status === 200 && res.json.ok === true && res.json.result.config.mode === 'team' && res.json.data.meta.mode === 'team')
  check('team.configure normalizes server url', res.json.result.config.serverUrl === teamBase)

  // unauthenticated team state is offline/empty but not an error
  state = await getState()
  check('team mode without session returns empty state', state.meta.mode === 'team' && state.conversations.length === 0 && state.meta.session === null)

  // bootstrap admin
  res = await action('team.bootstrap', {
    serverUrl: teamBase,
    token: 'test-bootstrap-token',
    teamName: 'Test Team',
    name: 'Admin',
    login: 'admin',
    password: 'password123',
  })
  check('team.bootstrap logs in as admin', res.status === 200 && res.json.ok === true && res.json.result.session.loggedIn === true)
  check('team.bootstrap session member is admin', res.json.result.session.member.role === 'admin')
  check('team.bootstrap persists mode', res.json.result.config.mode === 'team')

  state = await getState()
  check('team state exposes team + members + me', state.meta.mode === 'team' && state.team && state.team.name === 'Test Team' && state.members.length === 1 && state.me.role === 'admin')
  check('team state carries session', state.meta.session.loggedIn === true && state.meta.session.member.login === 'admin')

  // create conversation in team mode
  res = await action('conversation.create', { message: 'Buyer says the item arrived broken.', subject: 'Broken item', channel: 'amazon' })
  check('team conversation.create succeeds', res.status === 200 && res.json.ok === true && res.json.result && res.json.result.id)
  const teamConversationId = res.json.result.id
  state = await getState()
  check('created chat visible in team state', state.conversations.some(item => item.id === teamConversationId))

  // add member + assign
  res = await action('team.member.create', { name: 'Agent One', login: 'agent1', password: 'password123', role: 'agent' })
  check('team.member.create succeeds', res.status === 200 && res.json.ok === true)
  state = await getState()
  const agent = state.members.find(member => member.login === 'agent1')
  check('new member appears in team state', Boolean(agent) && agent.role === 'agent')

  res = await action('conversation.assign', { conversationId: teamConversationId, assigneeId: agent.id })
  check('conversation.assign succeeds', res.status === 200 && res.json.ok === true)
  state = await getState()
  const assigned = state.conversations.find(item => item.id === teamConversationId)
  check('conversation shows assignee', assigned && assigned.assigneeId === agent.id && assigned.assigneeName === 'Agent One')

  res = await action('conversation.addMessage', { conversationId: teamConversationId, message: 'Here is the photo.', sellerNote: 'Buyer sent photo' })
  check('team conversation.addMessage succeeds', res.status === 200 && res.json.ok === true)
  res = await action('assistant.respond', { conversationId: teamConversationId, message: 'Customer asks for a refund.' })
  check('team assistant.respond succeeds', res.status === 200 && res.json.ok === true && res.json.result.reply && typeof res.json.result.reply.draft === 'string' && res.json.result.reply.draft.length > 0)
  state = await getState()
  const withReply = state.conversations.find(item => item.id === teamConversationId)
  check('team conversation has buyer + AI messages', withReply && withReply.messages.length >= 3 && withReply.messages.some(m => m.role === 'seller'))
  check('team conversation message has seller note', withReply.messages.some(m => m.sellerNote && m.sellerNote.text === 'Buyer sent photo'))

  // unread count + mark read
  res = await action('conversation.markRead', { conversationId: teamConversationId })
  check('conversation.markRead succeeds', res.status === 200 && res.json.ok === true)

  // templates + review (admin can review; agent pending path is server-side tested)
  res = await action('template.save', { name: 'Test Template', category: 'shipping', subject: 'Re: {orderId}', body: 'Hello {buyerName}, ...' })
  check('team template.save succeeds', res.status === 200 && res.json.ok === true && res.json.result && res.json.result.id)
  const teamTemplateId = res.json.result.id
  state = await getState()
  check('team template visible in state', state.templates.some(item => item.id === teamTemplateId))

  res = await action('knowledge.save', { title: 'Shipping policy', category: 'shipping', keywords: 'shipping', content: 'Ships in 2 days.' })
  check('team knowledge.save succeeds', res.status === 200 && res.json.ok === true && res.json.result && res.json.result.id)

  // invites
  res = await action('team.invite.create', { role: 'agent', expiresInHours: 24 })
  check('team.invite.create returns invite code', res.status === 200 && res.json.ok === true && res.json.result && res.json.result.invite && Boolean(res.json.result.invite.code))
  state = await getState()
  check('team invite appears in state', state.invites.length === 1)

  // activity feed
  res = await action('team.activity', { limit: 30 })
  check('team.activity returns activity list', res.status === 200 && res.json.ok === true && Array.isArray(res.json.result.activity) && res.json.result.activity.length > 0)

  // status payload
  res = await action('team.status', {})
  check('team.status reports config + session + local counts', res.status === 200 && res.json.ok === true && res.json.result.session.loggedIn === true && res.json.result.localCounts.conversations === 5)

  // import local data
  res = await action('team.importLocal', {})
  check('team.importLocal refuses to overwrite existing team data', res.status === 400 && res.json.ok === false && /force=true/.test(res.json.error || ''))
  res = await action('team.importLocal', { force: true })
  check('team.importLocal with force succeeds', res.status === 200 && res.json.ok === true)
  state = await getState()
  check('imported local templates appear in team state', state.templates.length > 1)

  // logout
  res = await action('team.logout', {})
  check('team.logout succeeds', res.status === 200 && res.json.ok === true && res.json.result.session === null)
  state = await getState()
  check('after logout team state is empty', state.meta.mode === 'team' && state.messages === undefined && state.meta.session === null && state.conversations.length === 0)

  // switch back to local mode
  res = await action('team.configure', { mode: 'local', serverUrl: teamBase })
  check('team.configure switches back to local', res.status === 200 && res.json.ok === true && res.json.result.config.mode === 'local')
  state = await getState()
  check('local mode keeps local conversations', state.meta.mode === 'local' && state.conversations.length === 5 && state.conversations.some(item => item.id === 'CS-1001'))

  console.log(`\nAll ${passed} team checks passed.`)
} finally {
  hub.closeAll()
  await new Promise(resolve => teamServer.close(resolve))
  await new Promise(resolve => pluginServer.close(resolve))
  db.close()
  rmSync(serverRoot, { recursive: true, force: true })
  await fs.rm(pluginDataDir, { recursive: true, force: true })
}
