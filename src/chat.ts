export type ChatBot = { id: string; name: string; role: string; remoteId?: string }
export type ChatMessage = { role: 'user' | 'assistant'; content: string }
export type ChatStatus = {
  mode: 'demo' | 'grok' | 'bridge' | 'sdk'
  label: string
  bots: Array<{ id: string; name: string; role?: string; shape?: string; color?: string }>
}

let status: ChatStatus | undefined
let pairCode: string | undefined
let statusRequest = 0
const PAIR_KEY = 'mochi.pair'

export function setPairCode(code: string): void {
  pairCode = code.trim()
  status = undefined
  statusRequest++
  try {
    if (pairCode) sessionStorage.setItem(PAIR_KEY, pairCode)
    else sessionStorage.removeItem(PAIR_KEY)
  } catch {
    /* Private windows can still pair in memory. */
  }
}

export function requestOptions(): RequestInit {
  if (pairCode === undefined && typeof window !== 'undefined') {
    const fragment = new URLSearchParams(location.hash.slice(1))
    if (fragment.has('pair')) {
      setPairCode(fragment.get('pair')!)
      fragment.delete('pair')
      history.replaceState(
        history.state,
        '',
        location.pathname + location.search + (fragment.toString() ? '#' + fragment : ''),
      )
    } else {
      try {
        pairCode = sessionStorage.getItem(PAIR_KEY) ?? ''
      } catch {
        pairCode = ''
      }
    }
  }
  if (pairCode && !/^[\w-]{12,128}$/.test(pairCode)) throw new Error('请检查设备配对码。')
  if (pairCode && globalThis.isSecureContext === false) throw new Error('请从本机或 HTTPS 页面配对。')
  return {
    mode: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-Pico-Client': 'mochi',
      ...(pairCode ? { Authorization: 'Bearer ' + pairCode } : {}),
    },
  }
}

export async function errorFrom(res: Response) {
  const problem = await res.json().catch(() => null)
  return new Error(typeof problem?.error === 'string' ? problem.error : '对话服务暂时不可用，请检查连接。')
}

export async function getChatStatus(): Promise<ChatStatus> {
  const options = requestOptions()
  const request = ++statusRequest
  const res = await fetch('/api/chat/status', { ...options, signal: AbortSignal.timeout(18_000) }).catch(() => {
    throw new Error('连不上对话服务，请检查网络后重试。')
  })
  // A static build can play locally. A failed live session must never turn into a simulated reply.
  const staticBuild =
    !pairCode &&
    (!status || status.mode === 'demo') &&
    (res.status === 404 || (res.ok && res.headers.get('content-type')?.startsWith('text/html')))
  if (!staticBuild && !res.ok) throw await errorFrom(res)
  const next = staticBuild ? { mode: 'demo', label: '本地演示', bots: [] } : await res.json().catch(() => null)
  if (request !== statusRequest) throw new Error('连接已更新。')
  if (!['demo', 'grok', 'bridge', 'sdk'].includes(next?.mode) || !Array.isArray(next.bots) || !next.label) {
    throw new Error('对话服务没有返回有效的 Bot 列表。')
  }
  return (status = next)
}

// Called only after the user confirms cloud creation in the preview UI.
export async function createCloudBot({
  name,
  role,
  shape,
  color,
}: {
  name: string
  role: string
  shape: string
  color: string
}): Promise<ChatStatus['bots'][number]> {
  const current = status
  if (current?.mode !== 'sdk') throw new Error('请先连接 Grok Bot 账号。')
  const uncertain = new Error('无法确认创建结果，请先刷新 Grok Bot 名单，避免重复创建。')
  const res = await fetch('/api/chat/bots', {
    ...requestOptions(),
    method: 'POST',
    signal: AbortSignal.timeout(45_000),
    body: JSON.stringify({ mode: 'sdk', confirmed: true, name, role, shape, color }),
  }).catch(() => {
    throw uncertain
  })
  if (!res.ok) throw await errorFrom(res)
  const bot = await res.json().catch(() => null)
  if (status !== current || !bot?.id || !bot?.name || !bot?.shape || !bot?.color) throw uncertain
  if (!current.bots.some(item => item.id === bot.id)) current.bots.push(bot)
  return bot
}

function localReply(bot: ChatBot, messages: ChatMessage[]) {
  const turns = messages.filter(m => m.role === 'user')
  const latest = turns.at(-1)!.content
  const more = /再来|换一个|继续/.test(latest)
  const topic = more
    ? (turns
        .slice()
        .reverse()
        .find(m => !/再来|换一个|继续/.test(m.content))?.content ?? '灵感')
    : latest
  const voices = [
    [
      '研究',
      '我擅长把大问题拆成可以查证的小问题。',
      '选一件确信的事，试着为相反的结论找一个例子。你最想挑战哪个想法？',
    ],
    [
      '写作',
      '我喜欢帮故事找开头，也能一起琢磨措辞。',
      '给一件普通物品写一封辞职信。比如，闹钟决定从明天起只负责叫醒花朵。',
    ],
    [
      '计划',
      '我喜欢把远大的目标变成今天能走的一小步。',
      '试试反向清单。先写三件今天可以放心不做的事，腾出半小时给最想做的那一件。',
    ],
    ['灵感', '我喜欢把两个不相干的点子拼成新玩法。', '想象你正在设计一家只在下雨时开门的书店。它的门票会是什么？'],
  ]
  const [, intro, spark] = voices.find(([role]) => bot.role.includes(role)) ?? [
    '',
    '我陪你照料日常，也愿意听你说说今天的心情。',
    '给今天选一种颜色，找三样同色的小东西，拍成一张不露脸的心情照。',
  ]
  if (/介绍|你好|你是谁|你能|hello|^hi\b/i.test(topic)) {
    return `我是${bot.name}，你的${bot.role || '桌面搭档'}。${intro}这会儿在本地演示，试着让我给你一个灵感吧。`
  }
  if (/手势|怎么用|怎么玩|移动|滚动|操作/.test(topic)) {
    return '点我就能聊天。按住我，往旁边轻轻一甩，看看我会滚多远。在头显里也可以试试用拇指和食指捏住我。'
  }
  if (/安排|计划|日程|待办|效率/.test(topic)) {
    return more
      ? '如果只剩十分钟，先花两分钟列清单，留七分钟做最小的一步。最后一分钟写下下次从哪里接着做。'
      : '先挑一件今天完成后会让你松口气的事。\n① 关掉通知，专心做 25 分钟。\n② 起身喝水，休息 5 分钟。\n③ 收工前留 10 分钟，把明天的第一步写下来。'
  }
  if (/灵感|创意|点子|故事/.test(topic)) {
    const sparks = [
      spark,
      '想象一下，十年后的你给今天寄来一张明信片。背面只写了一句话。你希望看到什么？',
      '选两个桌面伙伴，给它们一件行李和一张单程车票。你觉得它们会去哪儿？',
    ]
    return sparks[
      (turns.filter(m => /灵感|创意|点子|故事|再来|换一个|继续/.test(m.content)).length - 1) % sparks.length
    ]
  }
  if (/休息|累|疲惫|压力|烦/.test(topic))
    return '先停一会儿吧。松开肩膀，把视线挪到远处。等想继续的时候，我还在桌上。'
  if (/谢谢|再见|晚安/.test(topic)) return '回头见！下次想聊天，点一下我就好。'
  return `「${Array.from(topic).slice(0, 18).join('')}${topic.length > 18 ? '…' : ''}」这个问题需要连接真正的 Bot。现在可以试试“帮我安排今天”或“给我一个灵感”。`
}

function playDemo(reply: string, emit: (chunk: string) => void, signal: AbortSignal): Promise<void> {
  const chars = Array.from(reply)
  return new Promise((resolve, reject) => {
    let index = 0
    let timer = setTimeout(tick, 320)
    function stop() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    function tick() {
      emit(chars.slice(index, index + 3).join(''))
      index += 3
      if (signal.aborted) return
      if (index < chars.length) timer = setTimeout(tick, 42)
      else {
        signal.removeEventListener('abort', stop)
        resolve()
      }
    }
    signal.addEventListener('abort', stop, { once: true })
  })
}

function recentTurns(messages: ChatMessage[]) {
  let length = 0
  const recent: ChatMessage[] = []
  for (const { role, content } of messages.slice(-15).reverse()) {
    if (length + content.length > 12_000) break
    if (content.trim()) recent.unshift({ role, content })
    length += content.length
  }
  return recent
}

export async function sendChat(
  bot: ChatBot,
  messages: ChatMessage[],
  onDelta: (chunk: string) => void,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  const last = messages.at(-1)
  if (last?.role !== 'user' || !last.content.trim()) throw new Error('请先说出你的问题。')
  if (last.content.length > 4000) throw new Error('消息有点长，请分成几次发送。')
  const { mode, bots } = status ?? (await getChatStatus())
  signal.throwIfAborted()
  const remote = mode === 'bridge' || mode === 'sdk'
  if (!remote && bot.remoteId) throw new Error('Grok Bot 连接已断开，请重新连接。')
  if (mode === 'demo') return playDemo(localReply(bot, messages), onDelta, signal)
  if (remote && !bots.some(b => b.id === bot.remoteId)) {
    throw new Error('请先选择要连接的 Grok Bot。')
  }
  // Existing cloud conversations need just this turn. Their history stays upstream.
  const payload = remote
    ? { mode, remoteId: bot.remoteId, messages: [{ role: last.role, content: last.content }] }
    : { mode, name: bot.name, role: bot.role, messages: recentTurns(messages) }
  const res = await fetch('/api/chat', {
    ...requestOptions(),
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  }).catch(() => {
    signal.throwIfAborted()
    throw new Error('网络中断，请先检查消息是否已送达。')
  })
  if (!res.ok) throw await errorFrom(res)
  if (!res.body || !res.headers.get('content-type')?.startsWith('application/x-ndjson')) {
    throw new Error('连接已变化，请重新连接对话服务。')
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read().catch(() => {
        signal.throwIfAborted()
        throw new Error('回复中断，请检查网络。')
      })
      if (done) throw new Error('回复提前中断。')
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop()!
      for (const line of lines) {
        if (!line.trim()) continue
        const frame = JSON.parse(line)
        if (frame.error) throw new Error(frame.error)
        if (frame.done) return
        if (typeof frame.delta === 'string') onDelta(frame.delta)
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}
