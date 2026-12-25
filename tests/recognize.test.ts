import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { isRecognitionReady, recognize } from '../server/recognize.ts'

const fixture = '.models/sherpa-onnx-x-asr-zipformer-transducer-zh-en-punct-int8-2026-06-03/test_wavs/0.wav'
const offline =
  !existsSync(fixture) || !isRecognitionReady()
    ? 'Run npm run voice:setup to enable the official offline X-ASR sample'
    : false

const signal = () => new AbortController().signal

function officialSample() {
  const wave = readFileSync(fixture)
  assert.equal(wave.toString('ascii', 8, 12), 'WAVE')
  assert.equal(wave.readUint16LE(20), 1)
  assert.equal(wave.readUint16LE(22), 1)
  assert.equal(wave.readUint32LE(24), 16000)
  assert.equal(wave.readUint16LE(34), 16)
  assert.equal(wave.toString('ascii', 36, 40), 'data')
  return wave.subarray(44, 44 + wave.readUint32LE(40))
}

test('rejects malformed, undersized, odd and oversized inputs before native loading', async () => {
  for (const length of [0, 7998, 8001, 960002]) {
    await assert.rejects(recognize(Buffer.alloc(length), signal()), { status: 400 })
  }
  if (existsSync(fixture)) await assert.rejects(recognize(readFileSync(fixture), signal()), { status: 400 })
})

test('already-cancelled and timed-out requests never reach recognition', async () => {
  await assert.rejects(recognize(Buffer.alloc(0), AbortSignal.abort()), { name: 'AbortError' })
  const timeout = AbortSignal.abort(new DOMException('Deadline', 'TimeoutError'))
  await assert.rejects(recognize(Buffer.alloc(0), timeout), { status: 504 })
})

test(
  'offline X-ASR reads Chinese and English in the official sample, keeps the caller buffer intact',
  { skip: offline },
  async () => {
    const pcm = officialSample()
    const text = await recognize(pcm, signal())
    assert.ok(text.includes('昨天') && /monday/i.test(text) && /[。！？]/u.test(text))
    assert.ok(pcm.equals(officialSample()))
    // A quiet quarter-second of that same recording must not dispatch a question.
    await assert.rejects(recognize(pcm.subarray(111000, 119000), signal()), { status: 422 })
  },
)

test(
  'the bounded decoder queue cancels only its intended request and recovers after an active abort',
  { skip: offline },
  async () => {
    const pcm = officialSample()
    const active = new AbortController()
    const queued = new AbortController()
    const first = assert.rejects(recognize(pcm, active.signal), { name: 'AbortError' })
    const second = assert.rejects(recognize(pcm, queued.signal), { name: 'AbortError' })
    await assert.rejects(recognize(pcm, signal()), { status: 429 })
    queued.abort()
    await second
    const replacement = recognize(pcm, signal())
    active.abort()
    await first
    assert.ok(/monday/i.test(await replacement))
  },
)
