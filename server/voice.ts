import type { IncomingMessage, ServerResponse } from 'node:http'
import { authorize } from './index.ts'
import { ChatError } from './providers.ts'
import { isRecognitionReady, recognize } from './recognize.ts'

const maxBytes = 16000 * 2 * 30
export function createVoiceApi(env: NodeJS.ProcessEnv) {
  let active = 0
  async function receive(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== 'POST') throw new ChatError(405, '请用 POST 提交语音。')
    if (req.headers['content-type'] !== 'application/octet-stream') throw new ChatError(415, '语音格式不匹配。')
    if (!isRecognitionReady()) throw new ChatError(503, '请先在电脑上运行 npm run voice:setup。')
    if (active >= 2) throw new ChatError(429, '正在识别其他语音，稍后再试。')
    if (Number(req.headers['content-length']) > maxBytes) throw new ChatError(413, '请把提问控制在 30 秒内。')
    const abort = new AbortController()
    res.once('close', () => abort.abort())
    const pieces: Buffer[] = []
    let bytes = 0
    active++
    try {
      for await (const piece of req.iterator({ destroyOnReturn: false })) {
        bytes += piece.length
        if (bytes > maxBytes) {
          req.resume()
          throw new ChatError(413, '这段话有点长，请分开提问。')
        }
        pieces.push(piece)
      }
      if (bytes < 8000 || bytes % 2) throw new ChatError(400, '没有听清，请再说一次。')
      const samples = Buffer.concat(pieces)
      try {
        const transcript = await recognize(samples, AbortSignal.any([abort.signal, AbortSignal.timeout(30000)]))
        if (!transcript.trim()) throw new ChatError(422, '没有听清，请再说一次。')
        return { text: transcript.trim() }
      } finally {
        if (samples.byteLength) samples.fill(0)
      }
    } finally {
      active--
    }
  }
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url !== '/api/voice') return next()
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    const error = (e: unknown) => {
      if (res.destroyed || res.writableEnded) return
      const known = e instanceof ChatError
      res
        .writeHead(known ? e.status : 500)
        .end(JSON.stringify({ error: known ? e.message : '语音识别暂不可用。' }))
    }
    try {
      authorize(req, env, true)
      void receive(req, res).then(value => {
        if (!res.destroyed) res.end(JSON.stringify(value))
      }, error)
    } catch (e) {
      error(e)
    }
  }
}
export const voiceApi = createVoiceApi(process.env)
