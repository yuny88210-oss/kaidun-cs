// Team-mode bridge for the Kaidun Customer Care plugin.
// Stores the team connection profile and session token in the local data
// directory and talks to the self-hosted Kaidun team server over HTTP.
import { promises as fs } from 'node:fs'
import path from 'node:path'

function normalizeServerUrl(raw) {
  let value = String(raw || '').trim()
  if (!value) return ''
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`
  return value.replace(/\/+$/u, '')
}

export function createTeamBridge({ dataDir }) {
  const configFile = path.join(dataDir, 'team.json')
  const authFile = path.join(dataDir, 'team-auth.json')
  let config = { mode: 'local', serverUrl: '', joinedAt: '' }
  let auth = null // { serverUrl, token, expiresAt, member, team }

  const ready = (async () => {
    await fs.mkdir(dataDir, { recursive: true })
    try {
      const parsed = JSON.parse(await fs.readFile(configFile, 'utf8'))
      if (parsed && typeof parsed === 'object') {
        config = {
          mode: parsed.mode === 'team' ? 'team' : 'local',
          serverUrl: normalizeServerUrl(parsed.serverUrl),
          joinedAt: typeof parsed.joinedAt === 'string' ? parsed.joinedAt : '',
        }
      }
    } catch { /* defaults */ }
    try {
      const parsed = JSON.parse(await fs.readFile(authFile, 'utf8'))
      if (parsed && typeof parsed === 'object' && typeof parsed.token === 'string' && parsed.token) {
        auth = {
          serverUrl: normalizeServerUrl(parsed.serverUrl),
          token: parsed.token,
          expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : '',
          member: parsed.member && typeof parsed.member === 'object' ? parsed.member : null,
          team: parsed.team && typeof parsed.team === 'object' ? parsed.team : null,
        }
      }
    } catch { /* not logged in */ }
  })()

  async function persistConfig() {
    const tmp = `${configFile}.tmp`
    await fs.writeFile(tmp, JSON.stringify(config, null, 2), { encoding: 'utf8', mode: 0o600 })
    await fs.rename(tmp, configFile)
  }

  async function persistAuth() {
    if (!auth) {
      try { await fs.unlink(authFile) } catch { /* absent */ }
      return
    }
    const tmp = `${authFile}.tmp`
    await fs.writeFile(tmp, JSON.stringify(auth, null, 2), { encoding: 'utf8', mode: 0o600 })
    await fs.rename(tmp, authFile)
  }

  function getConfig() {
    return { ...config }
  }

  async function updateConfig(patch = {}) {
    await ready
    const nextMode = patch.mode === 'team' || patch.mode === 'local' ? patch.mode : config.mode
    const nextServer = patch.serverUrl !== undefined ? normalizeServerUrl(patch.serverUrl) : config.serverUrl
    config = {
      ...config,
      mode: nextMode,
      serverUrl: nextServer,
      joinedAt: nextMode === 'team' && config.mode !== 'team' ? new Date().toISOString() : config.joinedAt,
    }
    await persistConfig()
    return getConfig()
  }

  function getAuth() {
    return auth ? { ...auth } : null
  }

  async function saveAuth(next) {
    await ready
    auth = next
      ? {
          serverUrl: normalizeServerUrl(next.serverUrl),
          token: String(next.token || ''),
          expiresAt: typeof next.expiresAt === 'string' ? next.expiresAt : '',
          member: next.member || null,
          team: next.team || null,
        }
      : null
    await persistAuth()
    return getAuth()
  }

  function activeServerUrl() {
    return auth?.serverUrl || config.serverUrl
  }

  async function request(method, subPath, body, { token, serverUrl, timeoutMs = 45000 } = {}) {
    const base = normalizeServerUrl(serverUrl || activeServerUrl())
    if (!base) throw new Error('团队服务器地址尚未配置。')
    const headers = {}
    if (body !== undefined) headers['content-type'] = 'application/json'
    const sessionToken = token !== undefined ? token : auth?.token
    if (sessionToken) headers.authorization = `Bearer ${sessionToken}`
    let response
    try {
      response = await fetch(`${base}/api/v1${subPath}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new Error('连接团队服务器超时，请检查网络或服务器是否已启动。')
      }
      throw new Error(`无法连接团队服务器（${base}），请检查地址与网络。`)
    }
    const text = await response.text()
    let parsed = null
    try { parsed = text ? JSON.parse(text) : null } catch { parsed = null }
    if (!response.ok) {
      const apiError = parsed && parsed.error && typeof parsed.error === 'object' ? parsed.error : null
      const message = apiError && typeof apiError.message === 'string'
        ? apiError.message
        : `团队服务器返回错误（HTTP ${response.status}）。`
      const error = new Error(message)
      error.status = response.status
      error.code = apiError && apiError.code ? apiError.code : `HTTP_${response.status}`
      error.details = apiError ? apiError.details : undefined
      throw error
    }
    if (parsed === null) throw new Error('团队服务器返回了无法解析的响应。')
    return parsed
  }

  async function requestBinary(subPath, { token, serverUrl, timeoutMs = 30000 } = {}) {
    const base = normalizeServerUrl(serverUrl || activeServerUrl())
    if (!base) throw new Error('团队服务器地址尚未配置。')
    const headers = {}
    const sessionToken = token !== undefined ? token : auth?.token
    if (sessionToken) headers.authorization = `Bearer ${sessionToken}`
    let response
    try {
      response = await fetch(`${base}/api/v1${subPath}`, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new Error('连接团队服务器超时，请检查网络或服务器是否已启动。')
      }
      throw new Error(`无法连接团队服务器（${base}），请检查地址与网络。`)
    }
    if (!response.ok) throw new Error(`团队服务器返回错误（HTTP ${response.status}）。`)
    const arrayBuffer = await response.arrayBuffer()
    return Buffer.from(arrayBuffer)
  }

  async function registerSession(result, serverUrl) {
    await saveAuth({
      serverUrl,
      token: result.token,
      expiresAt: result.expiresAt,
      member: result.member,
      team: result.team || null,
    })
    if (config.serverUrl !== normalizeServerUrl(serverUrl)) {
      config = { ...config, serverUrl: normalizeServerUrl(serverUrl) }
      await persistConfig()
    }
    return { member: result.member, team: result.team || null }
  }

  return {
    ready,
    getConfig,
    updateConfig,
    getAuth,
    saveAuth,
    request,
    requestBinary,
    registerSession,
    normalizeServerUrl,
  }
}
