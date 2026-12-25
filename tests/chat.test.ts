import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type RequestListener } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createApi } from '../server/index.ts'
import { getChatStatus, sendChat, setPairCode, type ChatMessage } from '../src/chat.ts'
import { Desk } from '../src/model.ts'

const user = (content: string): ChatMessage => ({ role: 'user', content })
const bot = { id: 'k', name: '小芽', role: '计划助手' }
const cli = createRequire(import.meta.url).resolve('grok-bot-bridge/dist/cli.js')
const clientHeader = { 'X-Pico-Client': 'mochi', 'Content-Type': 'application/json' }

async function listen(t: TestContext, handler: RequestListener) {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return 'http://127.0.0.1:' + address.port
}

// Browser requests go to the real middleware. Provider SDK requests must never leave this process.
async function desk(t: TestContext, env: NodeJS.ProcessEnv, upstream?: typeof fetch) {
  const api = createApi(env)
  const url = await listen(t, (req, res) => api(req, res, () => res.writeHead(404).end()))
  const localFetch = globalThis.fetch
  setPairCode('')
  t.mock.method(globalThis, 'fetch', (path: string, init?: RequestInit) => {
    if (String(path).startsWith('https://api.grok.com/') && upstream) return upstream(path, init)
    const target = new URL(path, url)
    assert.equal(target.origin, url)
    return localFetch(target, init)
  })
  return url
}

test('演示按角色回复，停止后不再追加内容', async t => {
  await desk(t, {})
  assert.equal((await getChatStatus()).mode, 'demo')
  let text = ''
  const stop = new AbortController()
  await sendChat(
    bot,
    [user('给我一个灵感')],
    chunk => {
      text += chunk
    },
    stop.signal,
  )
  assert.match(text, /反向清单/)
  let count = 0
  await assert.rejects(
    sendChat(
      bot,
      [user('帮我安排今天')],
      () => {
        count++
        stop.abort()
      },
      stop.signal,
    ),
    { name: 'AbortError' },
  )
  assert.equal(count, 1)
})

test('静态部署能反复进入演示，已建立的在线连接中断后不切换到演示', async t => {
  setPairCode('')
  let online = false
  t.mock.method(globalThis, 'fetch', async () =>
    online
      ? Response.json({ mode: 'grok', label: 'Grok API', bots: [] })
      : new Response('index.html', { headers: { 'Content-Type': 'text/html' } }),
  )
  assert.equal((await getChatStatus()).mode, 'demo')
  assert.equal((await getChatStatus()).mode, 'demo')
  online = true
  assert.equal((await getChatStatus()).mode, 'grok')
  online = false
  await assert.rejects(getChatStatus(), /有效的 Bot/)
})

test('连接不同服务时同一形象不会带上演示记录，发送失败后保留草稿', async t => {
  const storage = new Map<string, string>()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  const env: NodeJS.ProcessEnv = { GBB_SILENT: '1' }
  await desk(t, env)
  const table = new Desk()
  await table.connect()
  const sample = table.bots[0]
  await table.send(sample, '谢谢')
  assert.equal(sample.history.length, 2)
  env.XAI_API_KEY = 'fixture'
  await table.connect()
  assert.equal(table.bots[0].history.length, 0)
  env.GROK_BOTS = JSON.stringify([{ id: sample.id, name: 'XR', shape: sample.shape, color: sample.color }])
  await table.connect()
  assert.equal(table.bots.length, 1)
  const connected = table.bots[0]
  assert.equal(connected.remoteId, sample.id)
  assert.equal(connected.shape, sample.shape)
  assert.equal(connected.history.length, 0)
  assert.ok(table.physics.body(connected.id))
  await table.send(connected, '请稍后重试')
  assert.match(connected.error, /已暂停/)
  assert.equal(connected.draft, '请稍后重试')
  assert.deepEqual(connected.history, [])
  delete env.GROK_BOTS
  delete env.XAI_API_KEY
  await table.connect()
  assert.equal(table.bots[0].history[0].content, '谢谢')
})

test('Grok Bot 使用实际 gbb ask / answer，经本机 Webhook 匹配 ID，不转发历史或浏览器提供的名称', async t => {
  const home = await mkdtemp(join(tmpdir(), 'mochi-bridge-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const question = '--bot ignored\n下一步做什么？🎋'
  const reply = '先完成今天的第一件事。'
  let delivered = false
  const webhook = await listen(t, async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const payload = JSON.parse(body)
    assert.equal(req.headers.authorization, 'Bearer fixture')
    assert.equal(payload.event, 'ask')
    assert.equal(payload.to, 'Chief of Staff')
    assert.equal(payload.summary, question)
    assert.doesNotMatch(body, /旧消息|演示名称/)
    const result = spawnSync(process.execPath, [cli, 'answer', payload.message_id, '-'], {
      env: { GBB_HOME: home, GBB_NO_KEYCHAIN: '1' },
      input: reply,
      timeout: 3000,
    })
    assert.equal(result.status, 0)
    delivered = true
    res.end('ok')
  })
  await desk(t, {
    GROK_BOTS:
      '[{"id":"chief","name":"Chief of Staff","role":"计划助手","color":"#66B9FF","shape":"leaf","private":"secret"}]',
    GBB_HOME: home,
    GBB_NO_KEYCHAIN: '1',
    GBB_WEBHOOK_URL: webhook,
    GBB_WEBHOOK_KEY: 'fixture',
  })
  const status = await getChatStatus()
  assert.equal(status.mode, 'bridge')
  assert.doesNotMatch(JSON.stringify(status), /fixture|secret|private/)
  const request = { ...bot, remoteId: 'chief', name: '演示名称' }
  let answer = ''
  await sendChat(
    request,
    [user('旧消息'), user(question)],
    chunk => {
      answer += chunk
    },
    AbortSignal.timeout(8000),
  )
  assert.ok(delivered)
  assert.equal(answer, reply)
  await assert.rejects(
    sendChat(bot, [user('禁止发送')], () => {}, new AbortController().signal),
    /请先选择/,
  )
})

test('跨站、配对失误、失配的模式和名单外的目标都不能发出消息', async t => {
  const code = 'example-only-abc'
  const env = { GROK_BOTS: '["Alice"]', PICO_PAIR_CODE: code, GBB_SILENT: '1' }
  await desk(t, env)
  await assert.rejects(getChatStatus(), /配对码/)
  setPairCode(code)
  assert.equal((await getChatStatus()).bots[0].name, 'Alice')
  const headers = { ...clientHeader, Authorization: 'Bearer ' + code }
  const cross = await fetch('/api/chat/status', { headers: { ...headers, Origin: 'https://other.invalid' } })
  assert.equal(cross.status, 403)
  const post = async (body: object) =>
    (await fetch('/api/chat', { method: 'POST', headers, body: JSON.stringify(body) })).status
  const payload = { mode: 'bridge', remoteId: 'Bob', messages: [user('hi')] }
  assert.equal(await post(payload), 403)
  assert.equal(await post({ ...payload, mode: 'grok' }), 409)
  assert.equal(await post({ ...payload, messages: [{ role: 'system', content: 'x' }, user('hi')] }), 400)
  assert.equal(await post({ ...payload, extra: 'a'.repeat(65536) }), 413)
  await assert.rejects(
    sendChat({ ...bot, remoteId: 'Alice' }, [user('hi')], () => {}, AbortSignal.timeout(1000)),
    /已暂停/,
  )
  env.GROK_BOTS = '[{"name":"--bot"}]'
  await assert.rejects(getChatStatus(), /名单格式/)
})

test('xAI SDK 只读文本增量，保留对话，流中断与上游错误都不会退回模拟', async t => {
  const messages: ChatMessage[] = [user('你好'), { role: 'assistant', content: '你好呀' }, user('接下来呢')]
  let state = 'ok'
  let request: { url: string; body: Record<string, unknown> } | undefined
  await desk(t, { XAI_API_KEY: 'fixture', XAI_MODEL: 'test-model' }, async (url, init) => {
    request = { url: String(url), body: JSON.parse(String(init?.body)) }
    if (state === 'error') return Response.json({ error: { message: 'secret' } }, { status: 401 })
    const events: object[] = [
      { type: 'response.output_text.delta', delta: '先做' },
      { type: 'response.output_text.delta', delta: '第一步。' },
    ]
    if (state === 'ok') events.push({ type: 'response.completed' })
    return new Response(events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join(''), {
      headers: { 'Content-Type': 'text/event-stream' },
    })
  })
  assert.equal((await getChatStatus()).mode, 'grok')
  const answer: string[] = []
  const run = () => sendChat(bot, messages, chunk => answer.push(chunk), AbortSignal.timeout(2000))
  await run()
  assert.deepEqual(answer, ['先做', '第一步。'])
  assert.equal(request?.url, 'https://api.grok.com/v1/responses')
  assert.equal(request?.body.model, 'test-model')
  assert.equal(request?.body.store, false)
  assert.deepEqual((request?.body.input as unknown[]).slice(1), messages)
  state = 'truncated'
  await assert.rejects(run(), /没有返回完整回复/)
  state = 'error'
  await assert.rejects(run(), /密钥和模型权限/)
})
