import { timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { TLSSocket } from 'node:tls'
import type { ChatMessage, ChatStatus } from '../src/chat.ts'
import { creationRequest, nameKey, openDirect, usesDirect } from './direct.ts'
import { askBridge, ChatError, streamGrok } from './providers.ts'

function getStatus(env: NodeJS.ProcessEnv): ChatStatus {
  const roster = env.GROK_BOTS?.trim()
  if (!roster)
    return env.XAI_API_KEY?.trim()
      ? { mode: 'grok', label: 'Grok API', bots: [] }
      : { mode: 'demo', label: '本地演示', bots: [] }

  try {
    const parsed = JSON.parse(roster)
    if (!Array.isArray(parsed) || !parsed.length || parsed.length > 100) throw new Error()
    const bots = parsed.map(entry => {
      const { name, id = name, role, shape, color } = typeof entry === 'string' ? { name: entry } : entry
      if (
        [name, id].some(
          value =>
            typeof value !== 'string' ||
            !value.trim() ||
            value.length > 64 ||
            value.trim() !== value ||
            /^-|[\u0000-\u001f]/.test(value),
        )
      )
        throw new Error()
      if (role !== undefined && (typeof role !== 'string' || role.length > 256)) throw new Error()
      if (shape !== undefined && (typeof shape !== 'string' || !/^[\w-]{1,32}$/.test(shape))) throw new Error()
      if (color !== undefined && (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color))) throw new Error()
      return { id, name, role, shape, color }
    })
    if (new Set(bots.map(b => b.id)).size !== bots.length || new Set(bots.map(b => b.name)).size !== bots.length)
      throw new Error()
    return { mode: 'bridge', label: 'Grok Bot', bots }
  } catch {
    throw new ChatError(503, '服务端的 GROK_BOTS 名单格式有误，请检查名称和 ID。')
  }
}

export function authorize(req: IncomingMessage, env: NodeJS.ProcessEnv, live: boolean) {
  const { host, origin, authorization } = req.headers
  const site = req.headers['sec-fetch-site']
  const crossOrigin = origin && origin !== 'https://' + host && origin !== 'http://' + host
  if (!host || crossOrigin || (site && site !== 'same-origin') || req.headers['x-pico-client'] !== 'mochi') {
    throw new ChatError(403, '请从控制台所在页面连接。')
  }
  const local =
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
  const code = env.PICO_PAIR_CODE?.trim()
  if (!local && (live || code)) {
    const allowed = env.PICO_ORIGIN?.trim().replace(/\/$/, '')
    if (
      !(req.socket instanceof TLSSocket) ||
      allowed !== 'https://' + host ||
      (origin && origin !== allowed) ||
      !code
    ) {
      throw new ChatError(403, '请在服务端设置 HTTPS 站点地址和配对码。')
    }
  }
  if (code) {
    if (!/^[\w-]{12,128}$/.test(code)) throw new ChatError(503, '请检查服务端配对码格式。')
    const expected = Buffer.from('Bearer ' + code)
    const actual = Buffer.from(authorization ?? '')
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new ChatError(401, '请输入正确的设备配对码。')
    }
  }
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!/^application\/json(;|$)/i.test(req.headers['content-type'] ?? '')) {
    throw new ChatError(415, '请使用 JSON 发送消息。')
  }
  let bytes = 0
  const chunks: Buffer[] = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > 64 * 1024) {
      req.resume()
      throw new ChatError(413, '消息过长，请分成几次发送。')
    }
    chunks.push(chunk)
  }
  const invalid = new ChatError(400, '消息格式不正确。')
  let body
  try {
    body = JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw invalid
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid
  return body
}

async function readPayload(req: IncomingMessage) {
  const body = await readBody(req)
  const messages = body.messages
  if (
    !Array.isArray(messages) ||
    messages.length > 15 ||
    messages.at(-1)?.role !== 'user' ||
    messages.some(
      m => !['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string' || !m.content.trim(),
    ) ||
    messages.at(-1)!.content.length > 4000 ||
    messages.reduce((n, m) => n + m.content.length, 0) > 12_000
  ) {
    throw new ChatError(400, '消息格式不正确。')
  }
  return {
    mode: body.mode,
    name: body.name,
    role: body.role,
    remoteId: body.remoteId,
    messages: messages.map(({ role, content }): ChatMessage => ({ role, content })),
  }
}

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void

export function createApi(env: NodeJS.ProcessEnv): Middleware {
  const busy = new Set<string>()
  const creations = new Map<string, number>()
  let creating = false
  let active = 0

  async function createBot(req: IncomingMessage, res: ServerResponse, signal: AbortSignal) {
    const request = creationRequest(await readBody(req))
    if (signal.aborted) throw new ChatError(408, '请求超时，未提交创建。')
    const now = Date.now()
    const key = nameKey(request.name)
    for (const [id, time] of creations) if (now - time >= 60_000) creations.delete(id)
    if (creating || creations.has(key)) throw new ChatError(409, '请稍后刷新 Grok Bot 名单，避免重复创建。')
    if (creations.size >= 5) throw new ChatError(429, '创建过于频繁，请稍后再试。')
    // Keep an in-flight or uncertain submission reserved even after a disconnect.
    creating = true
    creations.set(key, now)
    try {
      const direct = await openDirect(env, signal)
      const bot = await direct.create(request)
      if (!res.destroyed) json(res, 201, bot)
    } finally {
      creating = false
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    const sdk = usesDirect(env)
    const statusOnly = path === '/api/chat/status'
    authorize(req, env, sdk || Boolean(env.GROK_BOTS?.trim() || env.XAI_API_KEY?.trim()))
    if (req.method !== (statusOnly ? 'GET' : 'POST')) throw new ChatError(405, '不支持该请求。')

    const abort = new AbortController()
    res.once('close', () => abort.abort())
    const mismatch = new ChatError(409, '对话模式已变化，请重新连接。')
    if (path === '/api/chat/bots') {
      if (!sdk) throw mismatch
      return createBot(req, res, AbortSignal.any([abort.signal, AbortSignal.timeout(40_000)]))
    }
    const payload = statusOnly ? undefined : await readPayload(req)
    if (payload && (payload.mode === 'sdk') !== sdk) throw mismatch
    if (res.destroyed) return
    const deadline = AbortSignal.timeout(statusOnly ? 15_000 : sdk || env.GROK_BOTS?.trim() ? 205_000 : 90_000)
    const signal = AbortSignal.any([abort.signal, deadline])
    const direct = sdk ? await openDirect(env, signal) : undefined
    const status = direct?.status ?? getStatus(env)
    if (!payload) return json(res, 200, status)
    const { mode, messages, remoteId, name, role } = payload
    if (mode !== status.mode || status.mode === 'demo') throw new ChatError(409, '对话模式已变化，请重新连接。')
    const target = status.bots.find(b => b.id === remoteId)
    if ((mode === 'bridge' || mode === 'sdk') && !target) throw new ChatError(403, '这个 Bot 没有获准连接。')
    if (
      !target &&
      (typeof name !== 'string' ||
        !name.trim() ||
        name.length > 64 ||
        typeof role !== 'string' ||
        role.length > 256)
    )
      throw new ChatError(400, '请检查 Bot 的名字和角色。')
    if (target && busy.has(target.id)) throw new ChatError(409, 'Bot 正在回复上一条消息。')
    if (active >= 5) throw new ChatError(429, '正在处理多条消息，请稍候。')
    if (res.destroyed) return

    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    const heartbeat = setInterval(() => res.write('\n'), 15_000)
    let hasText = false
    const emit = (delta: string) => {
      if (delta.trim()) hasText = true
      res.write(JSON.stringify({ delta }) + '\n')
    }
    if (target) busy.add(target.id)
    active++
    try {
      if (direct && target) emit(await direct.ask(target.id, messages.at(-1)!.content))
      else if (target) emit(await askBridge(env, target.name, messages.at(-1)!.content, signal))
      else if (typeof name === 'string' && typeof role === 'string')
        await streamGrok(env, name, role, messages, emit, signal)
      if (!hasText) throw new ChatError(502, '没有收到文字回复，请稍后再试。')
      res.end('{"done":true}\n')
    } catch (err) {
      if (deadline.aborted) throw new ChatError(504, '等待超时，请检查消息是否已送达。')
      throw err
    } finally {
      clearInterval(heartbeat)
      if (target) busy.delete(target.id)
      active--
    }
  }

  return (req, res, next) => {
    const path = req.url?.split('?')[0]
    if (path !== '/api/chat/status' && path !== '/api/chat' && path !== '/api/chat/bots') return next()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    void handle(req, res, path).catch(err => {
      if (res.destroyed || res.writableEnded) return
      const safe = err instanceof ChatError ? err : new ChatError(500, '对话服务出错，请稍后再试。')
      const body = { error: safe.message }
      if (res.headersSent) res.end(JSON.stringify(body) + '\n')
      else json(res, safe.status, body)
    })
  }
}

export const api = createApi(process.env)
