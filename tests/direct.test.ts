import assert from 'node:assert/strict'
import { chmod, link, mkdtemp, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test, type TestContext } from 'node:test'
import { createApi } from '../server/index.ts'
import { openDirect } from '../server/direct.ts'
import { createCloudBot, getChatStatus, sendChat, setPairCode } from '../src/chat.ts'

// Keep both hops in-process. Exercise our middleware and the pinned SDK's actual
// wire decoding, without opening a socket or consulting any user credentials.
function local(api: ReturnType<typeof createApi>, url: string, init: RequestInit) {
  const req = Object.assign(Readable.from([Buffer.from(String(init.body ?? ''))]), {
    method: init.method ?? 'GET',
    url,
    socket: { remoteAddress: '127.0.0.1' },
    headers: { host: 'localhost', ...Object.fromEntries(new Headers(init.headers)) },
  })
  return new Promise<Response>((resolve, reject) => {
    let status = 0,
      body = ''
    const headers = new Headers()
    let close: (() => void) | undefined
    const res = {
      setHeader: (key: string, value: string) => headers.set(key, value),
      writeHead(code: number, fields: Record<string, string>) {
        status = code
        for (const [k, v] of Object.entries(fields)) headers.set(k, v)
      },
      get headersSent() {
        return !!status
      },
      flushHeaders() {},
      once(_: string, listener: () => void) {
        close = listener
      },
      write(chunk: string) {
        body += chunk
      },
      end(chunk = '') {
        resolve(new Response(body + chunk, { status, headers }))
        close?.()
      },
    }
    api(req as unknown as IncomingMessage, res as unknown as ServerResponse, () =>
      reject(new Error('Unexpected path')),
    )
  })
}

const tokenEnv = { GROK_BOT_ACCESS_TOKEN: 'fixture-test-token' }
const bot = {
  agentId: 'fixture-id',
  kind: 1,
  name: '暖暖',
  title: '搭档',
  viewerSessionId: 'private-thread',
  avatarShape: 'flower',
  avatarColor: 'blue',
  avatarUrl: 'private-picture',
  description: 'private-prompt',
}
const list = 'ListGrokBotAgents',
  live = 'ListGrokBotAgentStatuses',
  send = 'SendGrokBotUserMessage'
const transcript = 'ListGrokBotTranscriptEntries',
  receipt = 'GetGrokBotSendStatus',
  create = 'CreateGrokBotAgent'
const roster = { agents: [bot] }
const agentStatus = {
  statuses: [{ agentId: bot.agentId, isRunning: false, live: { sessionId: bot.viewerSessionId } }],
}
const profile = { name: '小芽', role: '计划助手', shape: 'leaf', color: '#FF9800' }
const confirm = { ...profile, confirmed: true, mode: 'sdk' }
const text = '给我一个灵感'
const prompt = { role: 'user' as const, content: text }
const chat = { id: 'local', remoteId: bot.agentId, name: '本机名字', role: '本机角色' }
const headers = { 'X-Pico-Client': 'mochi', 'Content-Type': 'application/json' }
const post = (body: object, url = '/api/chat/bots') =>
  fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
const rpcError = (status = 503) => Response.json({ error: 'PRIVATE upstream body' }, { status })

type Rpc = { op: string; body: Record<string, unknown>; headers: Headers }
function fixture(t: TestContext, reply: (rpc: Rpc) => object, env: NodeJS.ProcessEnv = tokenEnv) {
  setPairCode('')
  const api = createApi(env)
  const calls: Rpc[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    if (url.startsWith('/api/chat')) return local(api, url, init)
    const request = {
      op: String(url).split('/').at(-1)!,
      body: JSON.parse(String(init.body)),
      headers: new Headers(init.headers),
    }
    calls.push(request)
    const response = reply(request)
    return response instanceof Response ? response : Response.json(response)
  })
  return calls
}

const seq = (n: number) => String(9007199254740993n + BigInt(n))
function entry(n: number, id: string, content: string, props: Record<string, unknown> = {}, updated = n) {
  const kind = String(props.kind ?? 'send-message')
  const body = { kind, id, message: { type: 'text', content }, ...props }
  return {
    seq: seq(n),
    updatedSeq: seq(updated),
    entryId: id,
    entryKind: kind,
    body: Buffer.from(JSON.stringify(body)).toString('base64'),
  }
}
const echo = entry(3, 'echo', text, { kind: 'user-message', turnId: 'this-turn' })

test('直连优先，按授权名单同步外观，隐藏会话、图片、权限和群组，发送前重查名单', async t => {
  let revoked = false
  const calls = fixture(
    t,
    () => ({
      truncated: true,
      agents: revoked
        ? []
        : [
            bot,
            { ...bot, agentId: 'room', kind: 2 },
            { ...bot, agentId: 'locked', accessOwnerOnly: true, viewerIsOwner: false },
          ],
    }),
    { ...tokenEnv, GROK_BOT_TOKEN_FILE: 'invalid', GROK_BOTS: 'bad', XAI_API_KEY: 'unused' },
  )
  assert.deepEqual(await getChatStatus(), {
    mode: 'sdk',
    label: 'Grok Bot · 部分',
    bots: [{ id: bot.agentId, name: '暖暖', role: '搭档', shape: 'flower', color: '#1084FE' }],
  })
  assert.equal(calls[0].headers.get('authorization'), 'Bearer fixture-test-token')
  assert.deepEqual(calls[0].body, { includeTeamAgents: false })
  assert.equal((await post({ mode: 'sdk', remoteId: 'room', messages: [prompt] }, '/api/chat')).status, 403)
  assert.equal(
    (await post({ mode: 'bridge', remoteId: bot.agentId, messages: [prompt] }, '/api/chat')).status,
    409,
  )
  revoked = true
  await assert.rejects(
    sendChat(chat, [prompt], () => {}, AbortSignal.timeout(2000)),
    /没有获准/,
  )
  assert.deepEqual(
    calls.map(r => r.op),
    [list, list, list],
  )
})

test('按回显和会话对齐 64 位序号，仅交付稳定的整段替换，发送一次且无本地历史', async t => {
  let snapshots = 0
  const calls = fixture(t, ({ op, body }) => {
    if (op === list) return roster
    if (op === live) return agentStatus
    if (op === send) return { delivery: 1, dispatched: true }
    if (op === receipt) return { status: 2, echoEntryId: 'echo' }
    if (op === transcript) {
      if (body.limit === 1) return { generation: 7, entries: [entry(1, 'old', '旧回复')] }
      snapshots++
      return {
        generation: 7,
        entries: [
          entry(1, 'old', '历史更新', {}, 19),
          entry(2, 'other', '回显前的回答'),
          echo,
          entry(4, 'wrong', '其他会话', { sessionId: 'wrong-session' }),
          entry(5, 'wrong-turn', '其他轮次', { turnId: 'earlier-turn' }),
          entry(6, 'wrong-parent', '其他回复', { replyToId: 'other' }),
          ...(snapshots > 1 ? [entry(7, 'answer', '完整回答', { replyToId: 'echo' }, 10)] : []),
          entry(7, 'answer', '半句话'),
          entry(8, 'closing', '后记'),
        ],
      }
    }
    return rpcError()
  })
  const result: string[] = []
  await sendChat(
    chat,
    [{ role: 'assistant', content: '旧消息' }, prompt],
    chunk => result.push(chunk),
    AbortSignal.timeout(7000),
  )
  assert.deepEqual(result, ['完整回答\n\n后记'])
  const sends = calls.filter(r => r.op === send)
  assert.equal(sends.length, 1)
  assert.equal(sends[0].body.text, text)
  assert.doesNotMatch(JSON.stringify(sends), /旧消息|本机/)
  assert.equal(sends[0].body.sessionId, bot.viewerSessionId)
  assert.equal(sends[0].body.agentId, bot.agentId)
  assert.ok(sends[0].body.messageId)
  assert.equal(calls.find(r => r.op === receipt)?.body.messageId, sends[0].body.messageId)
  assert.equal(snapshots, 3)
})

test('拒绝交错消息和转录重置，取消及未知送达不自动重发', async t => {
  let state = 'interleaved'
  const stop = new AbortController()
  const calls = fixture(t, ({ op, body }) => {
    if (op === list) return roster
    if (op === live) return agentStatus
    if (op === send) return state === 'error' ? rpcError() : { delivery: 1 }
    if (op === receipt) {
      if (state === 'abort') stop.abort()
      return { status: 2, echoEntryId: 'echo' }
    }
    if (op === transcript)
      return body.limit === 1
        ? { generation: 7, entries: [] }
        : {
            generation: state === 'reset' ? 8 : 7,
            entries: [echo, entry(4, 'other', '其他提问', { kind: 'user-message' }), entry(5, 'reply', '答复')],
          }
    return rpcError()
  })
  const direct = await openDirect(tokenEnv, stop.signal)
  const ask = () => direct.ask(bot.agentId, text)
  await assert.rejects(direct.ask('missing', text), /没有获准/)
  await assert.rejects(ask(), /另一条提问/)
  state = 'reset'
  await assert.rejects(ask(), /重置/)
  state = 'error'
  await assert.rejects(ask(), /无法确认送达/)
  state = 'abort'
  await assert.rejects(ask(), { name: 'AbortError' })
  assert.equal(calls.filter(r => r.op === send).length, 4)
})

test('云端新建需要配对、确认和 SDK 色值，只提交一次并将返回的真实 ID 加入缓存', async t => {
  const code = 'fixture-only-code'
  const calls = fixture(
    t,
    ({ op, body }) => (op === list ? roster : op === create ? { agent: { ...body, kind: 1 } } : rpcError()),
    { ...tokenEnv, PICO_PAIR_CODE: code },
  )
  assert.equal((await post(confirm)).status, 401)
  assert.equal(calls.length, 0)
  setPairCode(code)
  const status = await getChatStatus()
  const created = await createCloudBot(profile)
  const payload = calls.find(r => r.op === create)!.body
  assert.ok(payload.agentId)
  assert.deepEqual(payload, {
    agentId: created.id,
    name: profile.name,
    title: profile.role,
    description: '',
    avatarShape: 'leaf',
    avatarColor: 'yellow',
    kickstartRequested: false,
    introductionSuppressed: true,
  })
  assert.deepEqual(created, { ...profile, id: payload.agentId })
  assert.deepEqual(status.bots[1], created)
  await assert.rejects(createCloudBot(profile), /避免重复/)
  assert.equal(calls.filter(r => r.op === create).length, 1)
})

test('无确认、无效外形、附加任务和错误模式不会创建，失败不重试，短时间限制提交', async t => {
  const env = { ...tokenEnv }
  const calls = fixture(t, ({ op }) => (op === list ? roster : rpcError()), env)
  for (const change of [
    { confirmed: false },
    { name: '  ' },
    { shape: 'sample' },
    { color: '#FFFFFF' },
    { taskId: 'x' },
    { role: 'a\nb' },
  ]) {
    assert.equal((await post({ ...confirm, ...change })).status, 400)
  }
  assert.equal(calls.length, 0)
  assert.equal((await post({ ...confirm, name: bot.name })).status, 409)
  const result = await post(confirm)
  assert.equal(result.status, 502)
  const reason = await result.text()
  assert.match(reason, /无法确认创建/)
  assert.doesNotMatch(reason, /PRIVATE/)
  assert.equal((await post(confirm)).status, 409)
  for (const name of ['A', 'B', 'C']) assert.equal((await post({ ...confirm, name })).status, 502)
  assert.equal((await post({ ...confirm, name: 'D' })).status, 429)
  env.GROK_BOT_ACCESS_TOKEN = ''
  assert.equal((await post(confirm)).status, 409)
  assert.equal(calls.filter(r => r.op === create).length, 4)
})

test(
  '只读取明确指定且由当前用户独占的登录文件，拒绝宽松权限、软链接及硬链接',
  { skip: !process.getuid },
  async t => {
    const folder = await mkdtemp(join(tmpdir(), 'mochi-sdk-'))
    t.after(() => rm(folder, { recursive: true, force: true }))
    const path = join(folder, 'session.json'),
      alias = join(folder, 'alias')
    const env = { GROK_BOT_TOKEN_FILE: path }
    const calls = fixture(t, () => roster, env)
    await writeFile(path, JSON.stringify({ accessToken: 'fixture-only', selectedTeamId: 5 }), { mode: 0o600 })
    await getChatStatus()
    assert.equal(calls[0].headers.get('x-cursor-team-id'), '5')
    await chmod(path, 0o644)
    await assert.rejects(getChatStatus(), /登录文件/)
    await chmod(path, 0o600)
    await link(path, alias)
    await assert.rejects(getChatStatus(), /登录文件/)
    await unlink(alias)
    await symlink(path, alias)
    env.GROK_BOT_TOKEN_FILE = alias
    await assert.rejects(getChatStatus(), /登录文件/)
    env.GROK_BOT_TOKEN_FILE = path
    await chmod(folder, 0o777)
    await assert.rejects(getChatStatus(), /登录文件/)
    assert.equal(calls.length, 1)
  },
)
