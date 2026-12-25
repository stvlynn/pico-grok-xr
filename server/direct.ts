import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { GrokBotClient, SDKError, type Bot, type ClientOptions, type TranscriptEntry } from 'grok-bot-sdk'
import { DEFAULT_COLORS, resolveAgentAvatar, VALID_SHAPES } from 'grok-bot-sdk/avatar'
import type { ChatStatus } from '../src/chat.ts'
import { ChatError } from './providers.ts'

export function usesDirect(env: NodeJS.ProcessEnv) {
  return Boolean(env.GROK_BOT_ACCESS_TOKEN?.trim() || env.GROK_BOT_TOKEN_FILE?.trim())
}

// A separate SDK login is opt-in. Never discover credentials or inspect the desktop app.
async function credentials(env: NodeJS.ProcessEnv): Promise<ClientOptions> {
  const token = env.GROK_BOT_ACCESS_TOKEN?.trim()
  if (token) {
    if (!/^[!-~]{1,65536}$/.test(token)) throw new ChatError(503, '请检查服务端的 Grok Bot 访问令牌。')
    return { accessToken: token }
  }
  const invalid = new ChatError(503, '请检查 Grok Bot 登录文件的路径与权限，或在电脑上重新登录。')
  try {
    const arg = env.GROK_BOT_TOKEN_FILE?.trim() ?? ''
    const path = arg.startsWith('~/') ? join(homedir(), arg.slice(2)) : arg
    const uid = process.getuid?.()
    if (!isAbsolute(path) || uid === undefined || !constants.O_NOFOLLOW) throw invalid
    const dir = await realpath(dirname(path))
    const root = await realpath(process.cwd())
    const parent = await stat(dir)
    if (dir === root || dir.startsWith(root + sep) || parent.uid !== uid || parent.mode & 0o022) throw invalid
    // Verify the same open descriptor we read, rejecting symlinks, hard links and devices.
    const file = await open(
      join(dir, basename(path)),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    )
    try {
      const info = await file.stat()
      if (
        !info.isFile() ||
        info.uid !== uid ||
        info.nlink !== 1 ||
        ![0o400, 0o600].includes(info.mode & 0o777) ||
        info.size > 128 * 1024
      )
        throw invalid
      const { accessToken, selectedTeamId: teamId } = JSON.parse(await file.readFile('utf8'))
      if (
        typeof accessToken !== 'string' ||
        !/^[!-~]{1,65536}$/.test(accessToken) ||
        (teamId != null && (!Number.isSafeInteger(teamId) || teamId < 0))
      )
        throw invalid
      return { accessToken, teamId: teamId ?? undefined }
    } finally {
      await file.close()
    }
  } catch {
    throw invalid
  }
}

function failure(error: unknown, sent = false): ChatError {
  if (error instanceof ChatError) return error
  if (error instanceof SDKError) {
    if (error.httpStatus === 401 || error.httpStatus === 403)
      return new ChatError(502, 'Grok Bot 授权失效或权限不足，请在电脑上重新登录。')
    if (error.httpStatus === 429) return new ChatError(429, 'Grok Bot 请求过多，请稍后再试。')
    if (error.code === 'SEND_REFUSED') return new ChatError(502, 'Grok Bot 拒绝了这条消息。')
    if (error.code === 'SEND_UNCONFIRMED')
      return new ChatError(502, '无法确认送达，请先在 Grok Bot 中核对，避免重复发送。')
  }
  return new ChatError(
    502,
    sent ? '等待中断，请在 Grok Bot 中查看本次提问。' : '无法连接 Grok Bot，请检查网络和登录状态。',
  )
}

type Scope = { botId: string; sessionId: string }

async function running(client: GrokBotClient, scope: Scope) {
  const { statuses } = await client.listAgentStatuses([scope.botId])
  const row = statuses.find(s => s.agentId === scope.botId)
  if (row?.live?.sessionId && row.live.sessionId !== scope.sessionId) return false
  return row?.isRunning || row?.live?.isRunning || row?.live?.isComposingMessage || row?.live?.isRetrying
}

function messageOf(entry: TranscriptEntry) {
  const msg = entry.body?.message
  return msg && typeof msg === 'object' ? (msg as Record<string, unknown>) : undefined
}

// The SDK supplies whole updated entries, not deltas. Identify the user echo by
// receipt id, never by matching question text or by choosing the newest reply.
function answerAfterEcho(
  entries: TranscriptEntry[],
  scope: Scope,
  floor: bigint,
  messageId: string,
  echoId: string | null,
) {
  const fresh = entries.filter(
    row =>
      BigInt(row.seq) > floor &&
      (!row.body?.sessionId || row.body.sessionId === scope.sessionId) &&
      (!row.body?.agentId || row.body.agentId === scope.botId),
  )
  const echo = fresh.find(row =>
    echoId
      ? row.entryId === echoId
      : row.entryKind !== 'send-message' &&
        (row.body?.messageId === messageId || messageOf(row)?.id === messageId),
  )
  if (!echo) return ''
  const latest = new Map<string, TranscriptEntry>()
  for (const row of fresh) {
    if (BigInt(row.seq) <= BigInt(echo.seq) || (row.entryId && row.entryId === echo.entryId)) continue
    const id = row.entryId ?? 'seq:' + row.seq
    const old = latest.get(id)
    if (!old || BigInt(row.updatedSeq) > BigInt(old.updatedSeq)) latest.set(id, row)
  }
  const parts: string[] = []
  for (const row of [...latest.values()].sort((a, b) => Number(BigInt(a.seq) - BigInt(b.seq)))) {
    const body = row.body,
      msg = messageOf(row)
    const kind = String(body?.kind || row.entryKind)
    if (
      /^(user(-message|-input)?|receive-message|human-message|input-message|prompt)$/.test(kind) ||
      body?.role === 'user' ||
      msg?.role === 'user'
    ) {
      throw new ChatError(409, '会话里出现了另一条提问。请在 Grok Bot 中查看本次回复。')
    }
    if (kind !== 'send-message') continue
    const parent = body?.replyToId ?? msg?.replyToId
    if (parent && parent !== echo.entryId && parent !== messageId) continue
    if (body?.turnId && echo.body?.turnId && body.turnId !== echo.body.turnId) continue
    if (row.bodyOmitted || !body) throw new ChatError(502, '这条回复需要在 Grok Bot 中打开。')
    if (msg?.type === 'text' && typeof msg.content === 'string' && msg.content.trim())
      parts.push(msg.content.trim())
  }
  return parts.join('\n\n')
}

async function askBot(client: GrokBotClient, scope: Scope, text: string, signal: AbortSignal) {
  let sent = false
  try {
    if (await running(client, scope)) throw new ChatError(409, '这个 Bot 还在工作，请等它完成后再提问。')
    const before = await client.listTranscript({ ...scope, limit: 1 })
    const floor = before.entries.length ? BigInt(before.entries[0].seq) : -1n
    const messageId = randomUUID()
    signal.throwIfAborted()
    // A failed response may still mean delivery. There is exactly one send.
    const receipt = await client.sendMessage({ ...scope, messageId, text })
    sent = true
    if (receipt.botId !== scope.botId || receipt.messageId !== messageId || receipt.delivery === 'duplicate') {
      throw new ChatError(409, '投递结果不明确，请先在 Grok Bot 里检查这条消息。')
    }
    const started = Date.now()
    let previous = '',
      echoId: string | null = null
    let generation = before.entries.length || before.generation ? before.generation : undefined
    for (;;) {
      signal.throwIfAborted()
      if (!echoId) {
        const receiptStatus = await client.getSendStatus({
          ...scope,
          messageId,
          firstSentAgeMs: String(Math.max(0, Date.now() - started)),
        })
        if (receiptStatus.status === 'rejected') throw new ChatError(502, 'Grok Bot 拒绝了这条消息。')
        echoId = receiptStatus.echoEntryId
      }
      signal.throwIfAborted()
      const snapshot = await client.listTranscript({ ...scope, limit: 64 })
      generation ??= snapshot.generation
      if (snapshot.generation !== generation)
        throw new ChatError(409, '会话已重置，请在 Grok Bot 中查看本次提问。')
      const answer = answerAfterEcho(snapshot.entries, scope, floor, messageId, echoId)
      // A final snapshot is delivered once, preserving rewrites to a partial answer.
      if (answer && previous === answer && !(await running(client, scope))) return answer
      previous = answer
      await delay(Date.now() - started < 15_000 ? 1200 : 2500, undefined, { signal })
    }
  } catch (error) {
    signal.throwIfAborted()
    throw failure(error, sent)
  }
}

function profile(bot: Bot) {
  if (
    !['', '1', 'AGENT', 'GROK_BOT_AGENT_KIND_AGENT'].includes(bot.kind) ||
    !/^[\w-]{1,128}$/.test(bot.id) ||
    bot.sessionId.length > 256 ||
    (bot.accessOwnerOnly && !bot.viewerIsOwner)
  )
    return
  return {
    id: bot.id,
    name: bot.name.trim().slice(0, 64) || 'Grok Bot',
    role: (bot.title.trim() || bot.role.trim() || 'Grok Bot').slice(0, 256),
    shape: bot.avatar.character.shape,
    color: bot.avatar.character.baseHex,
  }
}

const palette = new Map(
  DEFAULT_COLORS.map(avatarColor => [
    resolveAgentAvatar({ agentId: 'palette', avatarColor }).character.baseHex,
    avatarColor,
  ]),
)

export function creationRequest(body: Record<string, unknown>) {
  const { name, role, shape, color } = body
  const avatarColor = typeof color === 'string' && palette.get(color)
  if (body.mode !== 'sdk' || body.confirmed !== true) throw new ChatError(400, '请先确认创建云端 Bot。')
  const valid = (v: unknown, max: number): v is string =>
    typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v)
  if (
    Object.keys(body).some(key => !['mode', 'confirmed', 'name', 'role', 'shape', 'color'].includes(key)) ||
    !valid(name, 64) ||
    !valid(role, 256) ||
    !avatarColor ||
    typeof shape !== 'string' ||
    !VALID_SHAPES.includes(shape)
  ) {
    throw new ChatError(400, '请检查 Bot 的名字、角色、外形和颜色。')
  }
  return { name: name.trim(), title: role.trim(), avatarShape: shape, avatarColor }
}

export const nameKey = (name: string) => name.trim().normalize('NFKC').toLowerCase()

// Re-read the authorized roster for every send. Never trust a session id, bot
// name, access grants or a recipient address supplied by the browser.
export async function openDirect(env: NodeJS.ProcessEnv, signal: AbortSignal) {
  try {
    const client = new GrokBotClient({
      ...(await credentials(env)),
      fetchImpl: (url, init) =>
        fetch(url, {
          ...init,
          redirect: 'error',
          signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
        }),
    })
    const roster = await client.listBots({ includeTeamAgents: false })
    const sessions = new Map<string, string>()
    const status: ChatStatus = { mode: 'sdk', label: roster.truncated ? 'Grok Bot · 部分' : 'Grok Bot', bots: [] }
    for (const bot of roster.bots) {
      const visible = profile(bot)
      if (!visible) continue
      if (sessions.has(bot.id)) throw new ChatError(502, 'Grok Bot 名单有重复项，请重新连接。')
      sessions.set(bot.id, bot.sessionId)
      status.bots.push(visible)
    }
    return {
      status,
      async ask(botId: string, text: string) {
        const sessionId = sessions.get(botId)
        if (sessionId === undefined) throw new ChatError(403, '这个 Bot 没有获准连接。')
        return askBot(client, { botId, sessionId }, text, signal)
      },
      async create(request: ReturnType<typeof creationRequest>) {
        if (roster.truncated) throw new ChatError(409, '当前名单不完整，请先在 Grok Bot 中核对。')
        if (roster.bots.some(bot => nameKey(bot.name) === nameKey(request.name))) {
          throw new ChatError(409, '已有同名 Bot，请从名单添加，或换个名字。')
        }
        signal.throwIfAborted()
        try {
          const result = await client.createBot({
            ...request,
            kickstartRequested: false,
            introductionSuppressed: true,
          })
          const created = profile(result.bot)
          if (created) return created
        } catch (error) {
          if (error instanceof SDKError && [401, 403, 429].includes(error.httpStatus ?? 0)) throw failure(error)
        }
        throw new ChatError(502, '无法确认创建结果，请先刷新 Grok Bot 名单，避免重复创建。')
      },
    }
  } catch (error) {
    if (signal.aborted) throw new ChatError(504, '读取 Grok Bot 名单超时，请重新连接。')
    throw failure(error)
  }
}
