import { captureVoice } from './microphone'
import { errorFrom, requestOptions } from './chat'
import type { Desk } from './model'

// Do not silently truncate a spoken name or role before account creation.
export function spokenField(text: string, limit: number) {
  const clean = text
    .replace(/\s+/gu, ' ')
    .replace(/[。！？.!?，,、；;]+$/u, '')
    .trim()
  if (!clean || clean.length > limit) throw Error('请重说，最多 ' + limit + ' 个字符。')
  return clean
}

export type VoicePhase = 'idle' | 'opening' | 'listening' | 'decoding' | 'review' | 'error'
export class Voice {
  phase: VoicePhase = 'idle'
  level = 0
  elapsed = 0
  voiced = false
  error = ''
  // Permission to start on dwell is intentionally scoped to this session.
  onPoint = false
  private operation?: AbortController
  private finish?: () => void
  private lastUpdate = 0
  constructor(private desk: Desk) {}
  get busy() {
    return this.phase === 'listening' || this.phase === 'opening' || this.phase === 'decoding'
  }
  get caption() {
    switch (this.phase) {
      case 'opening':
        return '请允许麦克风访问'
      case 'listening':
        return (this.voiced ? '正在听' : '请说话') + ' · ' + this.elapsed.toFixed(1) + ' 秒'
      case 'decoding':
        return '正在本地识别…'
      case 'review':
        return '确认后发送给 ' + (this.desk.current?.name ?? 'Bot')
      case 'error':
        return this.error
      default:
        return '录音仅在连接的电脑上识别'
    }
  }
  private change(phase: VoicePhase) {
    this.phase = phase
    this.desk.notify('voice')
  }
  cancel() {
    this.operation?.abort()
    this.operation = undefined
    this.finish = undefined
    this.elapsed = this.level = 0
    this.voiced = false
    this.error = ''
    this.change('idle')
  }
  async enable() {
    const audio = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
    for (const track of audio.getTracks()) track.stop()
    this.onPoint = true
    this.desk.notify('voice')
  }
  async start(dictate?: (text: string) => void) {
    const bot = this.desk.current
    if ((!dictate && (!bot || bot.active)) || this.busy) return
    this.error = ''
    this.elapsed = this.level = this.lastUpdate = 0
    this.voiced = false
    if (!this.desk.connected) {
      this.error = this.desk.problem || '请等服务连接完成后再试。'
      this.change('error')
      return
    }
    const op = (this.operation = new AbortController())
    const { signal } = op
    if (bot && !dictate) {
      bot.error = ''
      bot.draft = ''
    }
    this.change('opening')
    try {
      const mic = captureVoice(signal, (level, time, voiced) => {
        if (op !== this.operation) return
        this.level = level
        this.elapsed = time
        this.voiced = voiced
        if (this.phase === 'opening' || time - this.lastUpdate > 0.09) {
          this.lastUpdate = time
          this.change('listening')
        }
      })
      this.finish = mic.finish
      const pcm = await mic.pcm
      signal.throwIfAborted()
      this.finish = undefined
      this.change('decoding')
      const options = requestOptions()
      const headers = new Headers(options.headers)
      headers.set('Content-Type', 'application/octet-stream')
      // Standalone controller also works on headset browsers without AbortSignal.any.
      const network = new AbortController()
      const abort = () => network.abort()
      signal.addEventListener('abort', abort, { once: true })
      const timer = setTimeout(abort, 36_000)
      let text: unknown
      try {
        const res = await fetch('/api/voice', {
          ...options,
          headers,
          body: pcm,
          method: 'POST',
          signal: network.signal,
        }).catch(() => {
          throw Error(network.signal.aborted ? '识别超时，请重说。' : '识别服务连接中断，请检查电脑上的服务。')
        })
        if (!res.ok) throw await errorFrom(res)
        if (!res.headers.get('content-type')?.includes('application/json'))
          throw Error('请从电脑上的 Mochi 服务打开，以使用语音。')
        text = (await res.json()).text
      } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        new Uint8Array(pcm).fill(0)
      }
      if (op !== this.operation || bot !== this.desk.current) return
      if (typeof text !== 'string' || !text.trim()) throw Error('没有听清，请再说一次。')
      if (text.length > 4000) throw Error('请分成几次提问。')
      if (dictate) {
        dictate(text.trim())
        this.change('idle')
      } else if (bot) {
        bot.draft = text.trim()
        this.change('review')
      }
    } catch (e) {
      if (signal.aborted || op !== this.operation) return
      this.error = e instanceof Error ? e.message : '没有听清，请再说一次。'
      this.change('error')
    } finally {
      if (this.operation === op) {
        this.operation = undefined
        this.finish = undefined
      }
    }
  }
  stop() {
    if (this.phase === 'listening') this.finish?.()
    else this.cancel()
  }
  discard() {
    const b = this.desk.current
    if (b) {
      b.draft = ''
      b.error = ''
    }
    this.cancel()
  }
  commit() {
    const b = this.desk.current
    if (!b || this.busy || b.active || !b.draft.trim()) return
    this.cancel()
    void this.desk.send(b, b.draft)
  }
}
