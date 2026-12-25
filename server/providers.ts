import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { parse, resolve } from 'node:path'
import OpenAI from 'openai'
import type { ChatMessage } from '../src/chat.ts'

export class ChatError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const cli = createRequire(import.meta.url).resolve('grok-bot-bridge/dist/cli.js')

// The bridge is an installed, pinned CLI. Only the server roster selects a destination.
// User text goes through stdin, so it cannot be interpreted as a CLI flag or shell fragment.
export function askBridge(
  env: NodeJS.ProcessEnv,
  target: string,
  question: string,
  signal: AbortSignal,
): Promise<string> {
  if (env.GBB_SILENT === '1') throw new ChatError(503, 'Grok Bot 桥接已暂停发送。')
  const childEnv: NodeJS.ProcessEnv = {}
  for (const key of [
    'HOME',
    'PATH',
    'USERPROFILE',
    'SystemRoot',
    'GBB_NO_KEYCHAIN',
    'GBB_WEBHOOK_URL',
    'GBB_WEBHOOK_KEY',
  ]) {
    if (env[key]) childEnv[key] = env[key]
  }
  if (env.GBB_HOME) childEnv.GBB_HOME = resolve(env.GBB_HOME)
  return new Promise((fulfill, reject) => {
    const task = execFile(
      process.execPath,
      [cli, 'ask', target, '--wait', '180'],
      {
        env: childEnv,
        signal,
        windowsHide: true,
        maxBuffer: 256 * 1024,
        // gbb includes cwd in the webhook. Do not disclose the user's project path.
        cwd: parse(process.cwd()).root,
      },
      (err, stdout, stderr) => {
        if (!err && stdout.trim()) return fulfill(stdout.trim())
        // gbb errors may contain upstream response data. Never forward raw logs to the headset.
        if (err?.code === 2) return reject(new ChatError(504, 'Bot 还没回复。稍后可在电脑上用 gbb inbox 查看。'))
        if (/rate limit/i.test(stderr)) return reject(new ChatError(429, '桥接已达发送上限，请稍后再试。'))
        reject(new ChatError(502, '未收到 Grok Bot 回复。请检查电脑上的 Bridge 和授权。'))
      },
    )
    task.stdin?.on('error', () => {
      /* An aborted process also reports its failure above. */
    })
    task.stdin?.end(question)
  })
}

export async function streamGrok(
  env: NodeJS.ProcessEnv,
  name: string,
  role: string,
  messages: ChatMessage[],
  emit: (chunk: string) => void,
  signal: AbortSignal,
) {
  const key = env.XAI_API_KEY!.trim()
  const client = new OpenAI({
    apiKey: key,
    baseURL: 'https://api.grok.com/v1',
    maxRetries: 0,
    logLevel: 'off',
    // Avoid inheriting OpenAI account/organization headers from the host environment.
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        redirect: 'error',
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
      }),
  })
  try {
    const stream = await client.responses.create(
      {
        model: env.XAI_MODEL?.trim() || 'grok-4.7',
        store: false,
        stream: true,
        max_output_tokens: 2048,
        input: [
          {
            role: 'system',
            content: `你是用户桌上的 3D 伙伴${name}，你的角色是${role || '助手'}。用用户的语言简洁回答，适合在头显里阅读。你没有操作设备或访问个人数据的工具。`,
          },
          ...messages,
        ],
      },
      { signal },
    )
    for await (const event of stream) {
      if (event.type === 'response.output_text.delta') emit(event.delta)
      if (event.type === 'response.completed') return
      if (event.type === 'response.incomplete' || event.type === 'response.failed' || event.type === 'error') break
    }
    throw new ChatError(502, 'Grok 没有返回完整回复。请缩短问题后重试。')
  } catch (err) {
    if (err instanceof ChatError) throw err
    if (err instanceof OpenAI.APIError) {
      if (err.status === 429) throw new ChatError(429, 'Grok 请求过多或额度不足，请稍后再试。')
      if ([401, 403, 404].includes(err.status ?? 0))
        throw new ChatError(502, '请检查服务端的 xAI 密钥和模型权限。')
    }
    throw new ChatError(502, '暂时连不上 Grok，请检查服务端网络。')
  }
}
