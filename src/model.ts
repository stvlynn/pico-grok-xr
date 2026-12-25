import { Vector3 } from 'three'
import { SHAPES } from './avatar'
import { Voice } from './voice'
import { TablePhysics } from './physics'
import { getChatStatus, sendChat, type ChatStatus, type ChatBot, type ChatMessage } from './chat'

export const WIDTH = 1.1,
  DEPTH = 0.66,
  LIMIT = 12
export const PALETTE = [
  '#FFCB43',
  '#66B9FF',
  '#FF806F',
  '#B295FF',
  '#5CD7A7',
  '#FFA34B',
  '#F797C3',
  '#69D9E5',
  '#E6EE77',
  '#B3C3D9',
]
export const ACCOUNT_COLORS = [
  '#FF9800',
  '#1084FE',
  '#FF263C',
  '#9159FE',
  '#00C972',
  '#FF6700',
  '#FF309B',
  '#00BCA6',
  '#936439',
  '#777777',
]
export const QUICK = ['介绍一下你自己', '给我一个灵感', '帮我安排今天']
export type Profile = ChatBot & { shape: string; color: string }
export type Bot = Profile & {
  radius: number
  history: ChatMessage[]
  draft: string
  unread: boolean
  error: string
  active?: AbortController
  happy: number
}
export type Change = 'roster' | 'focus' | 'chat' | 'status' | 'settings' | 'action' | 'voice'
export type Play = 'bounce' | 'spin' | 'wave' | 'scatter' | 'reset'
type Saved = Profile & { x?: number; z?: number }
const samples = [
  ['阿蓝', '研究员', 'teardrop', 1],
  ['暖暖', '生活助手', 'flower', 0],
  ['桃桃', '写作搭档', 'squircle', 2],
  ['小芽', '计划助手', 'leaf', 4],
  ['星宝', '灵感搭档', 'star', 3],
] as const
const defaultBots: Profile[] = samples.map(([name, role, shape, i]) => ({
  name,
  role,
  shape,
  color: PALETTE[i],
  id: shape,
}))
export function seedOf(s: string) {
  let n = 17
  for (const c of s) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0
  return n
}
function read<T>(key: string, fallback: T): T {
  if (!('localStorage' in globalThis)) return fallback
  try {
    return JSON.parse(localStorage.getItem('mochi.2.' + key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
function save(key: string, data: unknown) {
  try {
    localStorage.setItem('mochi.2.' + key, JSON.stringify(data))
  } catch {
    return false
  }
  return true
}
export function positions(count: number) {
  const spot = (x: number, z: number) => new Vector3(x, 0, z)
  if (count === 1) return [spot(0, 0)]
  if (count === 2) return [spot(-0.18, 0), spot(0.18, 0)]
  if (count === 3) return [spot(-0.3, 0), spot(0, -0.065), spot(0.3, 0)]
  if (count === 4) return [spot(-0.235, -0.12), spot(0.235, -0.12), spot(-0.175, 0.145), spot(0.175, 0.145)]
  if (count === 5)
    return [spot(-0.364, -0.115), spot(0, -0.145), spot(0.364, -0.115), spot(-0.162, 0.16), spot(0.162, 0.16)]
  const rows = count <= 8 ? 2 : 3
  const result: Vector3[] = []
  for (let j = 0; j < rows; j++) {
    const cols = Math.ceil((count - result.length) / (rows - j))
    for (let i = 0; i < cols; i++)
      result.push(
        spot(
          (i - (cols - 1) / 2) * (0.84 / Math.max(2.6, cols - 1)),
          (j - (rows - 1) / 2) * (rows === 2 ? 0.255 : 0.198),
        ),
      )
  }
  return result
}
function validProfile(item: Saved) {
  return (
    item &&
    typeof item.id === 'string' &&
    item.id &&
    typeof item.name === 'string' &&
    typeof item.role === 'string' &&
    SHAPES.some(s => s.id === item.shape) &&
    /^#[0-9a-f]{6}$/i.test(item.color)
  )
}
export class Desk {
  width = WIDTH
  depth = DEPTH
  scale = 1
  physics = new TablePhysics(WIDTH, DEPTH, 0.018)
  readonly bots: Bot[] = []
  readonly voice = new Voice(this)
  readonly listeners = new Set<(event: Change) => void>()
  status: ChatStatus = { mode: 'demo', label: '本地演示', bots: [] }
  connected = false
  problem = ''
  selected = ''
  hover = ''
  names = !!read('names', true)
  reduced = !!read('reduced', globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  greet = true
  dirty = false
  private generation = 0
  // Positions are stored in a normalized preview frame, never as absolute
  // tracking coordinates. Calibrate anew on every AR session.
  fit(width: number, depth: number, scale = Math.min(width / WIDTH, depth / DEPTH, 1.15)) {
    const next = new TablePhysics(width, depth, 0.018 * scale)
    for (const b of this.bots) {
      const pos = this.physics.body(b.id)!.position.clone()
      b.radius = (b.radius / this.scale) * scale
      pos.set((pos.x * width) / this.width, b.radius, (pos.z * depth) / this.depth)
      next.add(b.id, b.radius, pos)
    }
    this.physics.dispose()
    this.physics = next
    this.width = width
    this.depth = depth
    this.scale = scale
  }
  slots(n: number) {
    return positions(n).map(p => p.set((p.x * this.width) / WIDTH, 0, (p.z * this.depth) / DEPTH))
  }
  suggestedName(shape: string) {
    const name = SHAPES.find(s => s.id === shape)?.label ?? '搭档'
    const taken = new Set([...this.status.bots, ...this.bots].map(b => b.name))
    if (!taken.has(name)) return name
    let i = 2
    while (taken.has(name + i)) i++
    return name + i
  }
  get current() {
    return this.bots.find(b => b.id === this.selected)
  }
  get key() {
    return 'desk.' + this.status.mode
  }
  get remote() {
    return ['bridge', 'sdk'].includes(this.status.mode)
  }
  get available() {
    return this.status.bots.filter(item => !this.bots.some(b => b.remoteId === item.id))
  }
  notify(event: Change) {
    for (const listener of this.listeners) listener(event)
  }
  constructor() {
    this.restore()
  }
  async connect() {
    this.connected = false
    const generation = ++this.generation
    try {
      const status = await getChatStatus()
      if (generation !== this.generation) return
      const reload = status.mode !== this.status.mode || ['bridge', 'sdk'].includes(status.mode)
      if (reload) this.unload()
      this.status = status
      this.problem = ''
      this.connected = true
      if (reload) this.restore()
    } catch (e) {
      if (generation !== this.generation) return
      this.connected = false
      this.problem = e instanceof Error ? e.message : '连接失败'
    }
    this.notify('status')
  }
  private unload() {
    this.persist()
    this.focus('')
    for (const bot of this.bots) {
      bot.active?.abort()
      this.physics.remove(bot.id)
    }
    this.bots.length = 0
  }
  remoteProfile(item: ChatStatus['bots'][number]): Profile {
    const seed = seedOf(item.id)
    return {
      id: 'r-' + item.id,
      remoteId: item.id,
      name: item.name,
      role: item.role || 'Grok Bot',
      shape: SHAPES.find(s => s.id === item.shape)?.id ?? SHAPES[seed % SHAPES.length].id,
      color: item.color && /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : PALETTE[seed % PALETTE.length],
    }
  }
  private restore() {
    const initial = this.remote ? this.status.bots.map(item => this.remoteProfile(item)) : defaultBots
    const saved = read<Saved[]>(this.key, initial)
    const records: Saved[] = (Array.isArray(saved) ? saved : initial)
      .filter(validProfile)
      .filter(b => (this.remote ? this.status.bots.some(item => item.id === b.remoteId) : !b.remoteId))
      .slice(0, LIMIT)
    const slots = this.slots(records.length)
    for (const [i, b] of records.entries()) {
      if (this.bots.some(bot => bot.id === b.id)) continue
      const slot = slots[i]
      if (Number.isFinite(b.x) && Number.isFinite(b.z) && Math.abs(b.x!) < WIDTH / 2 && Math.abs(b.z!) < DEPTH / 2)
        slot.set((b.x! * this.width) / WIDTH, 0, (b.z! * this.depth) / DEPTH)
      this.spawn(b, slot, i)
    }
    this.notify('roster')
  }
  private historyKey(bot: Profile) {
    return 'log.' + this.status.mode + '.' + (bot.remoteId ?? bot.id)
  }
  private spawn(profile: Profile, pos: Vector3, i: number) {
    const radius = this.scale * (profile.shape === 'flower' ? 0.086 : profile.shape === 'squircle' ? 0.074 : 0.079)
    const history = read<ChatMessage[]>(this.historyKey(profile), [])
    const bot: Bot = {
      ...profile,
      radius,
      history: Array.isArray(history)
        ? history
            .filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')
            .slice(-60)
        : [],
      draft: '',
      error: '',
      happy: 0,
      unread: false,
    }
    this.bots.push(bot)
    pos.y = radius + (this.reduced ? 0 : 0.032 + 0.033 * (i % 4))
    this.physics.add(bot.id, radius, pos)
    return bot
  }
  add(profile: Profile) {
    if (
      this.bots.length >= LIMIT ||
      !validProfile(profile) ||
      this.bots.some(b => b.id === profile.id || (profile.remoteId && profile.remoteId === b.remoteId))
    )
      return
    const slots = [...this.slots(this.bots.length + 1), ...this.slots(LIMIT)]
    const score = (p: Vector3) =>
      Math.min(
        ...this.bots.map(b => {
          const c = this.physics.body(b.id)!.position
          return Math.hypot(p.x - c.x, p.z - c.z)
        }),
      )
    const pos = slots.find(p => score(p) > 0.2 * this.scale) ?? slots.sort((a, b) => score(b) - score(a))[0]
    const bot = this.spawn(profile, pos, 3)
    bot.happy = 1.4
    this.greet = false
    this.persist()
    this.notify('roster')
    return bot
  }
  edit(id: string, changes: Pick<Profile, 'name' | 'role' | 'shape' | 'color'>) {
    const bot = this.bots.find(b => b.id === id)
    if (!bot || !validProfile({ ...bot, ...changes })) return
    if (changes.shape !== bot.shape) {
      const p = this.physics.body(id)!.position.clone()
      bot.radius = this.scale * (changes.shape === 'flower' ? 0.086 : changes.shape === 'squircle' ? 0.074 : 0.079)
      this.physics.add(id, bot.radius, p.setY(bot.radius))
    }
    Object.assign(bot, changes)
    this.persist()
    this.notify('roster')
  }
  remove(id: string) {
    const bot = this.bots.find(b => b.id === id)
    if (!bot) return
    if (this.selected === id) this.focus('')
    if (this.hover === id) this.hover = ''
    bot.active?.abort()
    save(this.historyKey(bot), [])
    this.physics.remove(id)
    this.bots.splice(this.bots.indexOf(bot), 1)
    this.persist()
    this.notify('roster')
  }
  focus(id: string) {
    if (id && !this.bots.some(bot => bot.id === id)) return
    if (!id || id !== this.selected) this.voice.cancel()
    this.selected = id
    if (id) this.greet = false
    if (this.current) this.current.unread = false
    this.notify('focus')
  }
  clear(bot: Bot) {
    if (bot.active) return
    bot.history = []
    bot.draft = ''
    bot.error = ''
    if (this.current === bot) this.voice.cancel()
    save(this.historyKey(bot), [])
    this.notify('chat')
  }
  async send(bot: Bot, text: string) {
    const question = text.trim()
    if (!question || question.length > 4000 || bot.active || !this.bots.includes(bot)) return
    if (!this.connected) {
      bot.error = this.problem || '正在连接，请稍后再试。'
      this.notify('chat')
      return
    }
    if (this.current === bot) this.voice.cancel()
    const req = (bot.active = new AbortController())
    bot.error = ''
    const prev = bot.history.slice(-58)
    const outgoing: ChatMessage[] = [...prev, { role: 'user', content: question }]
    const reply: ChatMessage = { role: 'assistant', content: '' }
    bot.history = [...outgoing, reply]
    bot.draft = ''
    this.notify('chat')
    try {
      await sendChat(
        bot,
        outgoing,
        chunk => {
          if (req.signal.aborted) return
          reply.content += chunk
          this.notify('chat')
        },
        req.signal,
      )
      if (req.signal.aborted) throw Error()
      if (!reply.content.trim()) throw Error('没有收到回复，请再试一次。')
      bot.happy = 1.35
      bot.unread = bot !== this.current
      save(this.historyKey(bot), bot.history)
      this.dirty = true
    } catch (e) {
      bot.history = prev
      bot.draft = question
      bot.error = req.signal.aborted
        ? this.remote
          ? '已停止等待。发出的提问无法撤回。'
          : '已停止回复。'
        : e instanceof Error
          ? e.message
          : '暂时无法回复，请重试。'
    } finally {
      bot.active = undefined
      this.notify('chat')
    }
  }
  settings() {
    save('names', this.names)
    save('reduced', this.reduced)
    this.notify('settings')
  }
  play(action: Play) {
    const slots = this.slots(this.bots.length)
    this.greet = false
    this.bots.forEach(({ id, radius }, i) => {
      if (this.physics.body(id)?.held) return
      const velocity = new Vector3()
      if (action === 'reset') {
        slots[i].y = radius + (this.reduced ? 0 : 0.04 + 0.02 * i)
        this.physics.reset(id, slots[i])
      } else if (action === 'spin') this.physics.spin(id, (i % 2 ? 1 : -1) * (13 + i * 1.2))
      else {
        if (action === 'bounce') velocity.set(0, 1.6 + Math.random() * 0.8, 0)
        if (action === 'wave') velocity.set(0.17, 1.1 + 0.24 * (i % 6), 0)
        if (action === 'scatter')
          velocity.set((Math.random() - 0.5) * 3.8, 1 + Math.random() * 1.2, (Math.random() - 0.5) * 3)
        this.physics.toss(id, velocity.multiplyScalar(Math.sqrt(this.scale)))
        this.bots[i].happy = 1.25
      }
    })
    this.dirty = true
    this.notify('action')
  }
  persist() {
    this.dirty = false
    save(
      this.key,
      this.bots.map(({ id, name, role, shape, color, remoteId }) => {
        const pos = this.physics.body(id)?.position
        return {
          id,
          name,
          role,
          shape,
          color,
          remoteId,
          x: pos && (pos.x * WIDTH) / this.width,
          z: pos && (pos.z * DEPTH) / this.depth,
        }
      }),
    )
  }
}
