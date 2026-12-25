const RATE = 16_000
const MAX_SAMPLES = 30 * RATE
const NO_SPEECH = '没有听到说话声，请靠近麦克风再试。'
const INTERRUPTED = '麦克风已中断，请重新提问。'
type Meter = (volume: number, elapsedSeconds: number, voiced: boolean) => void

// Prefer native 16 kHz conversion. For contexts locked to another hardware
// rate, integrate each input over the output sample interval, retaining the
// fractional remainder across blocks (including non-integer ratios like 44.1k).
class VoiceBuffer {
  private readonly data = new DataView(new ArrayBuffer(MAX_SAMPLES * 2))
  private phase = 0
  private total = 0
  private count = 0
  private power = 0
  private active = 0
  private lastSpeech = 0
  private noise = 0.002
  level = 0
  voiced = false
  get elapsed() {
    return this.count / RATE
  }

  constructor(private inputRate: number) {}

  push(block: Float32Array) {
    for (let i = 0; i < block.length; i++) {
      const sample = Number.isFinite(block[i]) ? Math.min(1, Math.max(-1, block[i])) : 0
      let remaining = RATE
      while (remaining > 0) {
        const portion = Math.min(remaining, this.inputRate - this.phase)
        this.total += sample * portion
        this.phase += portion
        remaining -= portion
        if (this.phase < this.inputRate) break
        const value = this.total / this.inputRate
        this.phase = this.total = 0
        this.data.setInt16(this.count * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true)
        this.count++
        this.power += value * value
        if (this.count % 160 === 0 && this.checkWindow()) return true
      }
    }
    return false
  }

  // Use 10 ms windows independent of browser packet size. Require sustained
  // energy to open the gate so a single tap does not submit a question.
  private checkWindow() {
    const rms = Math.sqrt(this.power / 160)
    this.power = 0
    this.level = Math.min(1, Math.max(rms * 6, this.level * 0.83))
    if (rms > Math.max(this.voiced ? 0.007 : 0.011, this.noise * 2.25)) {
      this.active = Math.min(9, this.active + 1)
      if (this.active >= 9) this.voiced = true
      if (this.voiced && this.active >= 3) this.lastSpeech = this.count
    } else {
      this.active = Math.max(0, this.active - 1)
      this.noise += (Math.min(0.009, rms) - this.noise) * 0.04
    }
    return (
      this.count >= MAX_SAMPLES ||
      (this.voiced ? this.count - this.lastSpeech >= 1.25 * RATE : this.count >= 7 * RATE)
    )
  }

  take() {
    if (!this.voiced) throw Error(NO_SPEECH)
    if (this.count < RATE / 4) throw Error('说话时间太短，请再说一次。')
    return this.data.buffer.slice(0, 2 * this.count)
  }

  clear() {
    new Uint8Array(this.data.buffer).fill(0)
  }
}

function microphoneError(error: unknown) {
  switch (error instanceof Error ? error.name : '') {
    case 'SecurityError':
    case 'NotAllowedError':
      return Error('请在系统和浏览器中允许麦克风访问。')
    case 'NotFoundError':
      return Error('找不到麦克风，请检查设备。')
    case 'NotReadableError':
      return Error('无法使用麦克风，请关闭可能占用它的应用。')
    default:
      return Error('无法启动录音，请检查麦克风权限后重试。')
  }
}

/** Call directly from the user action. No audio is played, persisted or sent here. */
export function captureVoice(
  signal: AbortSignal,
  onLevel: Meter,
): { pcm: Promise<ArrayBuffer>; finish: () => void } {
  let resolve!: (data: ArrayBuffer) => void, reject!: (error: Error) => void
  const pcm = new Promise<ArrayBuffer>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  let stopped = false
  let context: AudioContext | undefined
  let stream: MediaStream | undefined
  let source: MediaStreamAudioSourceNode | undefined
  let worklet: AudioWorkletNode | undefined
  let legacy: ScriptProcessorNode | undefined
  let sink: AnalyserNode | undefined
  let buffer: VoiceBuffer | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  let hardStop: ReturnType<typeof setTimeout> | undefined
  let lastReport = 0

  const abort = () => stop(new DOMException('已取消录音。', 'AbortError'))
  const interrupted = () => stop(Error(INTERRUPTED))
  const finish = () => stop()
  function release(input: MediaStream) {
    for (const track of input.getTracks()) {
      track.removeEventListener('ended', interrupted)
      track.stop()
    }
  }

  function stop(error?: Error) {
    if (stopped) return
    stopped = true
    clearTimeout(timeout)
    clearTimeout(hardStop)
    signal.removeEventListener('abort', abort)
    globalThis.removeEventListener?.('pagehide', abort)
    if (stream) release(stream)
    source?.disconnect()
    if (worklet) {
      worklet.port.onmessage = null
      worklet.onprocessorerror = null
      worklet.port.close()
      worklet.disconnect()
    }
    if (legacy) {
      legacy.onaudioprocess = null
      legacy.disconnect()
      sink?.disconnect()
    }
    if (context && context.state !== 'closed') void context.close().catch(() => {})
    try {
      if (error) reject(error)
      else if (buffer) resolve(buffer.take())
      else reject(Error('麦克风尚未就绪，请重试。'))
    } catch (e) {
      reject(e as Error)
    } finally {
      buffer?.clear()
      buffer = undefined
    }
  }

  function consume(block: Float32Array) {
    if (stopped || !buffer) return
    try {
      const wasVoiced = buffer.voiced
      const done = buffer.push(block)
      if (done || wasVoiced !== buffer.voiced || buffer.elapsed - lastReport >= 0.045) {
        lastReport = buffer.elapsed
        onLevel(buffer.level, buffer.elapsed, buffer.voiced)
      }
      if (done) finish()
    } catch {
      interrupted()
    }
  }

  async function openMic() {
    const input = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        sampleRate: RATE,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    })
    // The permission prompt is not cancellable. A late grant must not restart capture.
    if (stopped) return release(input)
    stream = input
    const track = input.getAudioTracks()[0]
    if (!track || track.readyState === 'ended') return interrupted()
    track.addEventListener('ended', interrupted)
    clearTimeout(timeout)
    timeout = setTimeout(() => stop(Error('麦克风启动超时，请重试。')), 7000)
  }

  async function setup() {
    if (
      !globalThis.navigator?.mediaDevices?.getUserMedia ||
      !globalThis.AudioContext ||
      globalThis.isSecureContext === false
    )
      return stop(Error('请用支持麦克风的浏览器，通过 HTTPS 或本机地址打开。'))
    try {
      context = new AudioContext({ sampleRate: RATE })
    } catch {
      context = new AudioContext()
    }
    const ctx = context
    if (!Number.isFinite(ctx.sampleRate) || ctx.sampleRate < 8000 || ctx.sampleRate > 384000)
      return stop(Error('浏览器的麦克风采样率不受支持。'))
    // Both permission and resume must start before the first await yields the gesture.
    const prepare = async () => {
      if (!ctx.audioWorklet || !globalThis.AudioWorkletNode) return false
      try {
        await ctx.audioWorklet.addModule('/voice-capture.js')
        return true
      } catch {
        return false
      }
    }
    const [, , ready] = await Promise.all([
      openMic(),
      ctx.state === 'suspended' ? ctx.resume() : undefined,
      prepare(),
    ])
    if (stopped || !stream) return
    source = ctx.createMediaStreamSource(stream)
    buffer = new VoiceBuffer(ctx.sampleRate)
    if (ready) {
      try {
        worklet = new AudioWorkletNode(ctx, 'voice-capture', {
          numberOfInputs: 1,
          numberOfOutputs: 0,
          channelCount: 1,
          channelCountMode: 'explicit',
        })
      } catch {
        /* Older runtimes can expose the module API without zero-output nodes. */
      }
    }
    if (worklet) {
      worklet.port.onmessage = event => consume(event.data)
      worklet.onprocessorerror = interrupted
      source.connect(worklet)
    } else {
      // A disconnected analyser keeps older Chromium graphs pulling samples.
      // The processor's output buffer stays untouched. Nothing reaches speakers.
      legacy = ctx.createScriptProcessor(1024, 1, 1)
      sink = ctx.createAnalyser()
      legacy.onaudioprocess = event => consume(event.inputBuffer.getChannelData(0))
      legacy.connect(sink)
      source.connect(legacy)
    }
    clearTimeout(timeout)
    // Wall-clock backstops also cover suspended contexts or missing input blocks.
    timeout = setTimeout(() => {
      if (!buffer?.voiced) stop(Error(NO_SPEECH))
    }, 7200)
    hardStop = setTimeout(finish, 30_000)
    onLevel(0, 0, false)
  }

  if (signal.aborted) abort()
  else {
    signal.addEventListener('abort', abort, { once: true })
    globalThis.addEventListener?.('pagehide', abort, { once: true })
    timeout = setTimeout(() => stop(Error('等待麦克风授权超时，请重试。')), 45_000)
    void setup().catch(error => stop(microphoneError(error)))
  }
  return { pcm, finish }
}
