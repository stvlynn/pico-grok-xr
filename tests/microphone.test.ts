import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test, type TestContext } from 'node:test'
import { runInNewContext } from 'node:vm'
import { captureVoice } from '../src/microphone.ts'

const tick = () => new Promise<void>(resolve => setImmediate(resolve))

// Fake the complete input graph. No device, playback, network or audio files.
function harness(t: TestContext, rate = 16000, legacy = false) {
  const levels: [number, number, boolean][] = []
  const controller = new AbortController()
  const requests: MediaStreamConstraints[] = []
  const count = { stop: 0, close: 0, resume: 0, port: 0 }
  const track = Object.assign(new EventTarget(), { readyState: 'live', stop: () => count.stop++ })
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] }
  let grant!: (s: typeof stream) => void, deny!: (e: Error) => void
  const permission = new Promise<typeof stream>((ok, fail) => {
    grant = ok
    deny = fail
  })
  const mediaDevices = {
    getUserMedia(request: MediaStreamConstraints) {
      requests.push(request)
      return permission
    },
  }
  const sink = { disconnect() {} }
  const processor = {
    onaudioprocess: null as ((event: unknown) => void) | null,
    connect(target: unknown) {
      assert.equal(target, sink)
    },
    disconnect() {},
  }
  const port = {
    onmessage: null as ((event: { data: Float32Array }) => void) | null,
    close() {
      count.port++
    },
  }
  class Context {
    state = 'suspended'
    sampleRate = rate
    get destination() {
      throw Error('Speaker connection attempted')
    }
    audioWorklet = {
      async addModule(path: string) {
        assert.equal(path, '/voice-capture.js')
        if (legacy) throw Error('module unavailable')
      },
    }
    async resume() {
      count.resume++
      this.state = 'running'
    }
    async close() {
      count.close++
      this.state = 'closed'
    }
    createMediaStreamSource(input: unknown) {
      assert.equal(input, stream)
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor(_length: number, channels: number) {
      assert.equal(channels, 1)
      return processor
    }
    createAnalyser() {
      return sink
    }
  }
  class Node {
    port = port
    constructor(_ctx: Context, name: string, opts: AudioWorkletNodeOptions) {
      assert.equal(name, 'voice-capture')
      assert.equal(opts.numberOfOutputs, 0)
      assert.equal(opts.channelCount, 1)
    }
    disconnect() {}
  }
  for (const [name, value] of Object.entries({
    navigator: { mediaDevices },
    AudioContext: Context,
    AudioWorkletNode: Node,
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (before) Object.defineProperty(globalThis, name, before)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  t.after(() => controller.abort())
  return {
    requests,
    levels,
    count,
    controller,
    track,
    deny,
    start() {
      return captureVoice(controller.signal, (level, time, voiced) => levels.push([level, time, voiced]))
    },
    async open() {
      grant(stream)
      await tick()
    },
    push(data: Float32Array) {
      if (legacy) processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => data } })
      else port.onmessage?.({ data })
    },
  }
}

test('requests only on invocation, reports readiness, and converts the minimum valid clip to PCM16 LE', async t => {
  const mic = harness(t)
  assert.equal(mic.requests.length, 0)
  const op = mic.start()
  assert.equal(mic.requests.length, 1)
  assert.equal(mic.count.resume, 1)
  assert.equal(mic.requests[0].video, false)
  assert.equal((mic.requests[0].audio as MediaTrackConstraints).noiseSuppression, true)
  assert.equal(mic.levels.length, 0)
  await mic.open()
  assert.deepEqual(mic.levels, [[0, 0, false]])
  const fixture = new Float32Array(4000).fill(0.05)
  fixture.set([-2, -0.5, 0, 0.5, 2, NaN])
  mic.push(fixture)
  op.finish()
  op.finish()
  assert.deepEqual(mic.count, { stop: 1, close: 1, resume: 1, port: 1 })
  const pcm = await op.pcm
  assert.equal(pcm.byteLength, 8000)
  assert.deepEqual([...new Uint8Array(pcm, 0, 12)], [0, 128, 0, 192, 0, 0, 0, 64, 255, 127, 0, 0])
  assert.equal(mic.levels.at(-1)?.[2], true)
  assert.ok(mic.levels.every(([v]) => v >= 0 && v <= 1))
})

for (const rate of [8000, 44100, 48000, 96000]) {
  test('legacy capture preserves duration across fractional blocks at ' + rate + ' Hz', async t => {
    const mic = harness(t, rate, true)
    const op = mic.start()
    await mic.open()
    const data = new Float32Array(rate / 2).fill(0.25)
    for (let i = 0; i < data.length; i += 253) mic.push(data.subarray(i, i + 253))
    op.finish()
    const pcm = await op.pcm
    assert.equal(pcm.byteLength, 16000)
    assert.equal(new DataView(pcm).getInt16(15998, true), 8192)
    assert.equal(mic.count.stop, 1)
  })
}

test('pausing does not close a question until 1.25 seconds after the last active window', async t => {
  const mic = harness(t)
  const op = mic.start()
  await mic.open()
  mic.push(new Float32Array(4800).fill(0.05))
  mic.push(new Float32Array(19200))
  assert.equal(mic.count.stop, 0)
  mic.push(new Float32Array(3200).fill(0.04))
  mic.push(new Float32Array(19999))
  assert.equal(mic.count.stop, 0)
  mic.push(new Float32Array(1000))
  assert.equal(mic.count.stop, 1)
  assert.equal((await op.pcm).byteLength, 2 * (4800 + 19200 + 3200 + 20000))
})

test('a transient tap is ignored and seven quiet seconds reject without submitting PCM', async t => {
  const mic = harness(t)
  const op = mic.start()
  await mic.open()
  const data = new Float32Array(7 * 16000)
  data[325] = 1
  mic.push(data)
  await assert.rejects(op.pcm, /没有听到/)
  assert.equal(mic.count.stop, 1)
})

test('manual finish rejects clips shorter than 250 ms', async t => {
  const mic = harness(t)
  const op = mic.start()
  await mic.open()
  mic.push(new Float32Array(3999).fill(0.05))
  op.finish()
  await assert.rejects(op.pcm, /时间太短/)
  assert.equal(mic.count.stop, 1)
})

test('a continuous input is capped at exactly 30 seconds', async t => {
  const mic = harness(t)
  const op = mic.start()
  await mic.open()
  mic.push(new Float32Array(31 * 16000).fill(0.04))
  assert.equal((await op.pcm).byteLength, 960000)
  assert.equal(mic.count.stop, 1)
})

test('cancelling before permission closes the context and immediately stops a late grant', async t => {
  const mic = harness(t)
  const op = mic.start()
  mic.controller.abort()
  await assert.rejects(op.pcm, { name: 'AbortError' })
  assert.equal(mic.count.close, 1)
  await mic.open()
  assert.equal(mic.count.stop, 1)
  assert.deepEqual(mic.levels, [])
  await assert.rejects(mic.start().pcm, { name: 'AbortError' })
  assert.equal(mic.requests.length, 1)
})

test('active cancellation releases input immediately and ignores late blocks', async t => {
  const mic = harness(t)
  const op = mic.start()
  await mic.open()
  mic.controller.abort()
  assert.equal(mic.count.stop, 1)
  mic.push(new Float32Array(8000).fill(0.06))
  await assert.rejects(op.pcm, { name: 'AbortError' })
  assert.deepEqual(mic.levels, [[0, 0, false]])
})

test('permission denial and device loss are readable in Chinese', async t => {
  await t.test('denied', async t => {
    const mic = harness(t)
    const op = mic.start()
    mic.deny(new DOMException('denied', 'NotAllowedError'))
    await assert.rejects(op.pcm, /允许麦克风/)
    assert.equal(mic.count.close, 1)
  })
  await t.test('ended', async t => {
    const mic = harness(t)
    const op = mic.start()
    await mic.open()
    mic.track.dispatchEvent(new Event('ended'))
    await assert.rejects(op.pcm, /中断/)
    assert.equal(mic.count.stop, 1)
  })
})

test('the packaged worklet transfers the mono input in order, without writing any output', () => {
  const blocks: Float32Array[] = []
  type Processor = { process(input: Float32Array[][]): boolean }
  let node!: Processor
  runInNewContext(readFileSync(new URL('../public/voice-capture.js', import.meta.url), 'utf8'), {
    sampleRate: 16000,
    AudioWorkletProcessor: class {
      port = { postMessage: (data: Float32Array) => blocks.push(data) }
    },
    registerProcessor(name: string, ctor: new () => Processor) {
      assert.equal(name, 'voice-capture')
      node = new ctor()
    },
  })
  node.process([[new Float32Array(73).fill(0.25)]])
  node.process([[new Float32Array(183).fill(0.5)]])
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].length, 256)
  assert.equal(blocks[0][72], 0.25)
  assert.equal(blocks[0][73], 0.5)
})
