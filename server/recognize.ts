import { fork, type ChildProcess } from 'node:child_process'
import { statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { ChatError } from './providers.ts'

// Run from the project root, including when Vite bundles its server config.
const entry = resolve('server/recognition-worker.mjs')
const dir = resolve('.models/sherpa-onnx-x-asr-zipformer-transducer-zh-en-punct-int8-2026-06-03')
const files = {
  encoder: resolve(dir, 'encoder-epoch-99-avg-1.int8.onnx'),
  decoder: resolve(dir, 'decoder-epoch-99-avg-1.onnx'),
  joiner: resolve(dir, 'joiner-epoch-99-avg-1.int8.onnx'),
  tokens: resolve(dir, 'tokens.txt'),
}

export function isRecognitionReady(): boolean {
  try {
    // Check the pinned release's sizes so a partial extraction isn't used.
    if (
      statSync(files.encoder).size !== 161_015_713 ||
      statSync(files.decoder).size !== 11_309_084 ||
      statSync(files.joiner).size !== 2_581_422 ||
      statSync(files.tokens).size !== 58_806
    )
      return false
    const sdk = createRequire(entry).resolve('sherpa-onnx-node')
    const platform = process.platform === 'win32' ? 'win' : process.platform
    const binary = createRequire(sdk).resolve('sherpa-onnx-' + platform + '-' + process.arch + '/sherpa-onnx.node')
    return statSync(entry).isFile() && statSync(binary).size > 0
  } catch {
    return false
  }
}

interface Job {
  pcm: Buffer
  signal: AbortSignal
  abort: () => void
  resolve: (text: string) => void
  reject: (error: unknown) => void
}

// Only the head is in flight. A second request can wait without loading
// another 175 MB model. Cancellation of a waiting request never touches it.
const jobs: Job[] = []
let worker: ChildProcess | undefined
const unavailable = () => new ChatError(503, '本地语音识别暂不可用，请检查模型和运行环境。')
const abortReason = (signal: AbortSignal) =>
  signal.reason?.name === 'TimeoutError' ? new ChatError(504, '语音识别超时，请再说一次。') : signal.reason

function stop() {
  const child = worker
  worker = undefined
  child?.kill('SIGKILL')
}

function finish(job: Job, error: unknown, text?: string) {
  const index = jobs.indexOf(job)
  if (index < 0) return
  jobs.splice(index, 1)
  job.signal.removeEventListener('abort', job.abort)
  if (text !== undefined) job.resolve(text)
  else job.reject(error)
  if (index > 0) return
  if (jobs.length) dispatch(jobs[0])
  else {
    // Keep the model warm while the HTTP server is alive, not the reverse.
    worker?.channel?.unref()
    worker?.unref()
  }
}

function failed(child: ChildProcess) {
  if (child !== worker) return
  stop()
  if (jobs.length) finish(jobs[0], unavailable())
}

function launch() {
  // Keep native work, failures and diagnostics out of the HTTP process.
  // The recognizer has no reason to inherit application tokens or CLI flags.
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['SystemRoot', 'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH', 'TMPDIR', 'TEMP', 'TMP']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const child = fork(entry, [], {
    env,
    execArgv: [],
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  child.on('error', () => failed(child))
  child.once('exit', () => failed(child))
  child.once('disconnect', () => failed(child))
  child.on('message', data => {
    if (child !== worker || !jobs.length) return
    if (typeof data !== 'string') return failed(child)
    if (!/[\p{L}\p{N}]/u.test(data)) return finish(jobs[0], new ChatError(422, '没有听清，请再说一次。'))
    finish(jobs[0], null, data.trim())
  })
  return child
}

function dispatch(job: Job) {
  try {
    const child = (worker ??= launch())
    child.ref()
    child.channel?.ref()
    child.send({ files, pcm: job.pcm }, error => {
      if (error && job === jobs[0]) failed(child)
    })
  } catch {
    stop()
    finish(job, unavailable())
  }
}

/** Raw mono 16 kHz signed little-endian PCM. The caller owns its buffer. */
export async function recognize(pcm: Buffer, signal: AbortSignal): Promise<string> {
  if (signal.aborted) throw abortReason(signal)
  if (
    !Buffer.isBuffer(pcm) ||
    pcm.length < 8_000 ||
    pcm.length > 960_000 ||
    pcm.length % 2 ||
    (pcm.toString('ascii', 0, 4) === 'RIFF' && pcm.toString('ascii', 8, 12) === 'WAVE')
  ) {
    throw new ChatError(400, '请提供 0.25 到 30 秒的单声道 16 kHz PCM 语音。')
  }
  if (jobs.length >= 2) throw new ChatError(429, '正在识别其他语音，请稍后再试。')
  if (!isRecognitionReady()) throw unavailable()

  return new Promise((resolve, reject) => {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)])
    const job: Job = {
      pcm,
      signal: deadline,
      resolve,
      reject,
      abort() {
        // A synchronous native call cannot be interrupted using JS callbacks.
        // Terminate only the decoder running this job and discard its result.
        if (job === jobs[0]) stop()
        finish(job, abortReason(deadline))
      },
    }
    deadline.addEventListener('abort', job.abort, { once: true })
    jobs.push(job)
    if (jobs.length === 1) dispatch(job)
  })
}
