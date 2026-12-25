import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { IncomingMessage, ServerResponse, type IncomingHttpHeaders } from 'node:http'
import { Socket } from 'node:net'
import { test } from 'node:test'
import { TLSSocket } from 'node:tls'
import { isRecognitionReady } from '../server/recognize.ts'
import { createVoiceApi } from '../server/voice.ts'

const fixture = '.models/sherpa-onnx-x-asr-zipformer-transducer-zh-en-punct-int8-2026-06-03/test_wavs/0.wav'
const ready = isRecognitionReady()
const code = 'fixture-pair-0123'
const authorization = 'Bearer ' + code
type Api = ReturnType<typeof createVoiceApi>
type Options = { method?: string; headers?: IncomingHttpHeaders; tls?: boolean; address?: string }

// Run the real voice middleware against in-memory streams. Even the TLS socket
// is unconnected. No browser, microphone, HTTP listener or chat handler is used.
function request(api: Api, options: Options = {}) {
  const socket = options.tls ? new TLSSocket(new Socket()) : new Socket()
  Object.defineProperty(socket, 'remoteAddress', { value: options.address ?? '127.0.0.1' })
  const req = new IncomingMessage(socket)
  req.method = options.method ?? 'POST'
  req.url = '/api/voice'
  req.headers = {
    host: 'localhost:4173',
    'x-pico-client': 'mochi',
    'sec-fetch-site': 'same-origin',
    'content-type': 'application/octet-stream',
    ...options.headers,
  }
  const res = new ServerResponse(req)
  const reply = new Promise<string>((resolve, reject) => {
    res.end = ((body: string) => {
      resolve(body)
      return res
    }) as ServerResponse['end']
    api(req, res, () => reject(new Error('Voice request unexpectedly fell through')))
  }).finally(() => socket.destroy())

  async function check(status: number) {
    const body = JSON.parse(await reply)
    assert.equal(res.statusCode, status)
    assert.equal(res.getHeader('cache-control'), 'no-store')
    assert.equal(res.getHeader('x-content-type-options'), 'nosniff')
    assert.equal(res.getHeader('content-type'), 'application/json; charset=utf-8')
    const key = status === 200 ? 'text' : 'error'
    assert.deepEqual(Object.keys(body), [key])
    const message = body[key]
    assert.ok(typeof message === 'string' && message.trim().length > 0)
    assert.ok(!message.includes(code))
    return message
  }
  return { req, check }
}

function submit(api: Api, status: number, options?: Options, bytes?: Buffer) {
  const { req, check } = request(api, options)
  if (bytes) req.push(bytes)
  req.push(null)
  return check(status)
}

test('语音入口先验证控制台、来源和同站请求，再检查格式或模型', async () => {
  const api = createVoiceApi({})
  for (const headers of [
    { 'x-pico-client': undefined },
    { origin: 'https://other.invalid' },
    { 'sec-fetch-site': 'cross-site' },
    { host: 'desk.invalid:4173' },
  ]) {
    await submit(api, 403, { method: 'GET', headers })
  }
  await submit(api, 403, { address: '192.0.2.12' })
  await submit(api, 405, { method: 'GET', headers: { origin: 'http://localhost:4173' } })
  await submit(api, 415, { headers: { 'content-type': 'application/json' } })
  await submit(api, ready ? 400 : 503)
})

test('本机启用配对后拒绝缺失或错误的凭据，配对成功后才校验录音', async () => {
  const api = createVoiceApi({ PICO_PAIR_CODE: code })
  await submit(api, 401)
  await submit(api, 401, { headers: { authorization: 'Bearer fixture-pair-0124' } })
  await submit(api, 415, { headers: { authorization, 'content-type': 'audio/wav' } })
  await submit(createVoiceApi({ PICO_PAIR_CODE: 'short' }), 503)
})

test('局域网语音入口必须同时满足 TLS、指定站点和配对码', async () => {
  const host = 'desk.invalid:4173'
  const origin = 'https://' + host
  const remote = { address: '192.0.2.12', tls: true, method: 'GET', headers: { host, origin, authorization } }
  const api = createVoiceApi({ PICO_PAIR_CODE: code, PICO_ORIGIN: origin })
  await submit(api, 403, { ...remote, tls: false })
  await submit(createVoiceApi({ PICO_ORIGIN: origin }), 403, remote)
  await submit(createVoiceApi({ PICO_PAIR_CODE: code, PICO_ORIGIN: 'https://other.invalid' }), 403, remote)
  await submit(api, 401, { ...remote, headers: { host, origin } })
  await submit(api, 405, remote)
})

test('声明长度和分块累计长度均受 30 秒上限约束，过短或不完整采样被拒绝', { skip: !ready }, async () => {
  const api = createVoiceApi({})
  const declared = request(api, { headers: { 'content-length': '960001' } })
  await declared.check(413)
  const streamed = request(api, { headers: { 'transfer-encoding': 'chunked' } })
  streamed.req.push(Buffer.alloc(960000, 0x41))
  await new Promise<void>(resolve => setImmediate(resolve))
  streamed.req.push(Buffer.from('ab'))
  streamed.req.push(null)
  await streamed.check(413)
  for (const length of [7998, 8001]) await submit(api, 400, {}, Buffer.alloc(length, 0x41))
})

test('两个并行上传占满名额，异常不会泄露内部信息且会释放名额', { skip: !ready }, async () => {
  const api = createVoiceApi({})
  const first = request(api)
  const second = request(api)
  await submit(api, 429)
  first.req.destroy(new Error('internal-test-detail'))
  const error = await first.check(500)
  assert.doesNotMatch(error, /internal-test-detail/)
  await submit(api, 400)
  second.req.push(null)
  await second.check(400)
})

test(
  '已配对的离线语音请求只返回转录文本，安静片段不触发提问',
  {
    skip: !ready || !existsSync(fixture) ? '需可选官方 X-ASR 样本' : false,
  },
  async () => {
    const api = createVoiceApi({ PICO_PAIR_CODE: code })
    const wave = readFileSync(fixture)
    assert.equal(wave.toString('ascii', 36, 40), 'data')
    const pcm = wave.subarray(44, 44 + wave.readUInt32LE(40))
    const options = { headers: { authorization } }
    const text = await submit(api, 200, options, pcm)
    assert.ok(text.includes('昨天') && /monday/i.test(text))
    await submit(api, 422, options, pcm.subarray(111000, 119000))
  },
)
