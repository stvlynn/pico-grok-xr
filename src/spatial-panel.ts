import * as T from 'three'
import { LIMIT, ACCOUNT_COLORS, PALETTE, QUICK, type Change, type Profile } from './model'
import { SHAPES, createAvatar } from './avatar'
import { createCloudBot } from './chat'
import { spokenField } from './voice'
import type { Placement } from './placement'
import type { World } from './world'

type Creation = {
  bot: Profile
  shape: number
  state: 'edit' | 'review' | 'pending' | 'failed'
  failure: string
  automaticName: boolean
}
type Key = { x: number; y: number; w: number; h: number; action: string }
const width = 1040
const ink = '#192a43',
  muted = '#526480',
  blue = '#245afa'
const normal = new T.Vector3()
const plane = new T.Plane()
const curve = (s: string, n: number) =>
  Array.from(s).length > n
    ? Array.from(s)
        .slice(0, n - 1)
        .join('') + '…'
    : s

/** A true ray-interactive panel. Immersive browsers need no DOM overlay or system keyboard. */
export class SpatialPanel {
  private readonly canvas = document.createElement('canvas')
  private readonly c = this.canvas.getContext('2d')!
  private readonly material = new T.MeshBasicMaterial({ transparent: true, depthWrite: false })
  private readonly mesh = new T.Mesh(new T.PlaneGeometry(), this.material)
  private readonly keys: Key[] = []
  private dirty = true
  private layout = ''
  private hover = ''
  private offset = 0
  private maxOffset = 0
  private choose = -1
  private playMenu = false
  private preview?: Profile
  private creator?: Creation
  private model?: ReturnType<typeof createAvatar>
  private modelKey = ''
  private lastFrame = 0
  get picking() {
    return this.choose >= 0
  }
  private currentScene = ''
  private readonly origin = new T.Vector3()
  private readonly back = new T.Vector3()
  private readonly redraw = (type: Change) => {
    if (type === 'focus') {
      this.offset = 0
      this.choose = -1
      this.playMenu = false
      this.creator = undefined
      this.preview = undefined
    }
    if (type === 'chat' || type === 'voice') this.offset = 0
    this.dirty = true
  }
  constructor(
    private world: World,
    private place: Placement,
  ) {
    this.canvas.width = width
    this.world.scene.add(this.mesh)
    this.world.desk.listeners.add(this.redraw)
  }
  private box(x: number, y: number, w: number, h: number, r: number, color: string) {
    const c = this.c
    c.fillStyle = color
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fill()
  }
  private text(str: string, x: number, y: number, size = 32, color = ink, w = 960, center = false, bold = false) {
    const c = this.c
    c.textBaseline = 'middle'
    c.textAlign = center ? 'center' : 'left'
    c.font = (bold ? '650 ' : '500 ') + size + 'px system-ui, sans-serif'
    c.fillStyle = color
    c.fillText(str, x, y, w)
  }
  private key(label: string, action: string, x: number, y: number, w: number, h = 68, accent = false) {
    this.keys.push({ x, y, w, h, action })
    const hover = action === this.hover
    this.box(x, y, w, h, Math.min(h * 0.365, 22), hover ? '#0d2e75' : accent ? blue : '#e7edf6')
    this.text(
      label,
      x + w * 0.5,
      y + h * 0.5 + 1,
      h > 54 ? 31 : 28,
      hover || accent ? 'white' : ink,
      w - 12,
      true,
      true,
    )
  }
  private setup() {
    const { phase, points, error, surface } = this.place
    const goal = ['靠近你的左角', '靠近你的右角', '远侧的桌边'][points.length]
    let title = '看向真实桌面',
      hint = '缓慢环视桌面，或手动选取一块空白区域。'
    if (phase === 'manual') {
      title = points.length + 1 + ' / 3　' + goal
      hint = '让食指尖或手柄光点贴近桌面，轻捏或扣扳机记录。'
    } else if (surface) {
      title = '确认可用区域　' + Math.round(surface.width * 100) + ' × ' + Math.round(surface.depth * 100) + ' cm'
      hint = '请确认蓝线在空桌面内，捏合或扣扳机放置。'
    }
    this.text(title, 40, 54, 42, ink, 930, false, true)
    this.text(error || hint, 40, 119, 31, error ? '#ae382a' : muted)
    if (phase === 'review') this.key('放在这里', 'confirm', 36, 175, 329, 72, true)
    if (phase === 'scan') this.key('手动标定', 'manual', 36, 175, 329, 72, true)
    if (phase === 'manual')
      this.key(points.length ? '上一步' : '自动识别', points.length ? 'undo' : 'scan', 36, 175, 329)
    if (phase !== 'scan') this.key(phase === 'review' ? '手动重选' : '重新开始', 'manual', 378, 175, 308)
    else this.key('重新检测', 'scan', 378, 175, 308)
    this.key('退出', 'exit', 699, 175, 301)
  }
  private home() {
    const d = this.world.desk
    this.text('Mochi', 32, 44, 36, ink, 170, false, true)
    this.text(
      d.status.label +
        (d.voice.onPoint ? '  ·  指向停留说话，捏住拖动，松手抛出' : '  ·  指向停留唤起麦克风，捏住移动'),
      202,
      44,
      28,
      muted,
      810,
    )
    const items = this.playMenu
      ? [
          ['返回', 'back'],
          ['弹一弹', 'bounce'],
          ['转圈', 'spin'],
          ['跳浪花', 'wave'],
          ['翻滚', 'scatter'],
          ['归位', 'reset'],
        ]
      : [
          ['添加', 'add'],
          ['弹一弹', 'bounce'],
          ['一起玩', 'play'],
          ['归位', 'reset'],
          ['重定位', 'scan'],
          ['退出', 'exit'],
        ]
    items.forEach(([label, action], i) => this.key(label, action, 24 + i * 167, 86, 156, 66, !i))
  }
  private picker() {
    const d = this.world.desk
    const entries = d.remote ? d.available : SHAPES
    this.preview = undefined
    if (this.creator) {
      this.createView(this.creator)
      return
    }
    this.text('添加 Bot', 40, 45, 38, ink, 425, false, true)
    if (d.bots.length < LIMIT && (d.status.mode === 'sdk' || !d.remote)) {
      this.key(d.remote ? '新建云端 Bot' : '自定义', 'custom', 553, 16, 282, 60, true)
    }
    this.key('取消', 'close', 855, 16, 150, 60)
    if (!entries.length || d.bots.length >= LIMIT) {
      this.text(
        !entries.length ? '名单中的 Bot 都在桌上了' : '桌上已有 12 个 Bot，先在预览中移走一个吧。',
        520,
        150,
        32,
        muted,
        940,
        true,
      )
      return
    }
    const i = (this.choose + entries.length) % entries.length
    const shape = SHAPES[i % SHAPES.length]
    const color = PALETTE[i % PALETTE.length]
    this.preview = d.remote
      ? d.remoteProfile(d.available[i])
      : { id: crypto.randomUUID(), name: d.suggestedName(shape.id), role: '生活助手', shape: shape.id, color }
    this.text(curve(this.preview.name, 13), 392, 121, 36, ink, 396)
    this.text(
      curve(this.preview.role, 12) + '   ·   ' + (i + 1) + ' / ' + entries.length,
      392,
      168,
      27,
      muted,
      398,
    )
    this.key('上一个', 'prev', 34, 105, 182)
    this.key('下一个', 'next', 822, 105, 182)
    this.key('放到桌上', 'spawn', 274, 211, 492, 70, true)
  }
  // The picker uses the same animated 3D geometry as the physical toy.
  private updatePreview() {
    const preview = this.picking && this.place.phase === 'placed' ? this.preview : undefined
    const key = preview ? preview.shape + preview.color : ''
    if (key !== this.modelKey) {
      this.model?.root.removeFromParent()
      this.model?.dispose()
      this.model = undefined
      this.modelKey = key
      if (preview) {
        this.model = createAvatar(preview.shape, preview.color, 71)
        this.world.scene.add(this.model.root)
      }
    }
    if (!this.model) return
    const { root } = this.model
    const x = this.creator ? 165 : 304,
      y = this.creator ? 210 : 141
    const scale = (this.mesh.scale.x / width) * (this.creator ? 87 : 48)
    root.position.set(x / width - 0.5, 0.5 - y / this.canvas.height, scale * 1.05)
    this.mesh.localToWorld(root.position)
    root.scale.setScalar(scale)
    root.quaternion.copy(this.mesh.quaternion)
    if (!this.world.desk.reduced) root.rotateY(0.24 * Math.sin(this.world.time * 2.3))
    this.model.update(Math.min(0.045, this.world.time - this.lastFrame), {
      mood: 'idle',
      gazeX: 0,
      gazeY: 0,
      speed: 0,
      impact: 0,
      reduced: this.world.desk.reduced,
    })
    this.lastFrame = this.world.time
  }
  private createView(create: Creation) {
    const d = this.world.desk,
      v = d.voice
    const { bot, state, shape } = create
    this.preview = bot
    const colors = d.remote ? ACCOUNT_COLORS : PALETTE
    this.text(d.remote ? '在 Grok Bot 账号中新建' : '自定义 Bot', 40, 48, 37, ink, 748, false, true)
    this.text(SHAPES[shape].label, 165, 338, 30, muted, 245, true)
    this.text('名字', 333, 125, 27, muted)
    this.text(bot.name, 333, 170, 36, ink, 442)
    this.text('角色', 333, 227, 27, muted)
    this.text(bot.role, 333, 271, 36, ink, 442)
    if (state !== 'pending') this.key('取消', 'close', 855, 16, 150, 60)
    if (v.busy) {
      this.text(v.caption, 520, 388, 34, blue, 910, true)
      this.key('取消收音', 'cancelDictation', 202, 431, 296, 78)
      if (v.phase === 'listening') this.key('结束收音', 'finish', 532, 431, 296, 78, true)
      return
    }
    if (state !== 'edit') {
      if (state === 'review') {
        this.text('确认后会在已登录账号中创建，移出桌面不会删除它。', 520, 392, 30, muted, 958, true)
        this.key('返回修改', 'revise', 33, 433, 374, 78)
        this.key('确认创建', 'create', 429, 433, 571, 78, true)
      } else
        this.text(
          create.failure || '正在创建，请稍候…',
          520,
          429,
          33,
          create.failure ? '#a43829' : blue,
          933,
          true,
        )
      return
    }
    this.key('说名字', 'name', 799, 117, 200, 75)
    this.key('说角色', 'role', 799, 218, 200, 75)
    colors.forEach((color, i) => {
      const x = 321 + i * 68
      this.keys.push({ x, y: 306, w: 65, h: 72, action: 'color' + i })
      if (color === bot.color || this.hover === 'color' + i)
        this.box(x + 1, 313, 60, 60, 30, color === bot.color ? ink : '#b3c0d8')
      this.box(x + 6, 318, 50, 50, 25, 'white')
      this.box(x + 9, 321, 44, 44, 22, color)
    })
    this.text(
      v.error || '轻捏可换造型和颜色，也可直接使用默认名字。',
      520,
      404,
      27,
      v.error ? '#a43829' : muted,
      972,
      true,
    )
    this.key('上个造型', 'previousShape', 34, 440, 221, 75)
    this.key('下个造型', 'nextShape', 269, 440, 221, 75)
    this.key(d.remote ? '下一步' : '放到桌上', 'proceed', 516, 440, 481, 75, true)
  }
  private edit(key: string, create: Creation) {
    const d = this.world.desk,
      v = d.voice
    if (key === 'finish') v.stop()
    if (key === 'cancelDictation') v.cancel()
    if (v.busy || create.state === 'pending') return
    if (key === 'create' && create.state === 'review' && d.status.mode === 'sdk') {
      const status = d.status
      create.state = 'pending'
      void createCloudBot(create.bot)
        .then(remote => {
          if (d.status === status) d.add(d.remoteProfile(remote))
          if (this.creator === create) d.focus('')
        })
        .catch(e => {
          create.state = 'failed'
          create.failure = e instanceof Error ? e.message : '未确认创建结果，请刷新名单核对。'
          this.dirty = true
        })
      return
    }
    if (key === 'revise') create.state = 'edit'
    if (create.state !== 'edit') return
    const b = create.bot
    if (key === 'name' || key === 'role') {
      void v.start(text => {
        if (create !== this.creator) return
        b[key] = spokenField(text, key === 'name' ? 12 : 24)
        if (key === 'name') create.automaticName = false
      })
    }
    if (key === 'nextShape' || key === 'previousShape') {
      create.shape = (create.shape + (key === 'nextShape' ? 1 : -1) + SHAPES.length) % SHAPES.length
      b.shape = SHAPES[create.shape].id
      if (create.automaticName) b.name = d.suggestedName(b.shape)
    }
    if (/^color[0-9]$/.test(key)) b.color = (d.remote ? ACCOUNT_COLORS : PALETTE)[Number(key.slice(-1))]
    if (key === 'proceed') {
      if (d.status.mode === 'sdk') create.state = 'review'
      else if (!d.remote) {
        d.add(b)
        d.focus('')
      }
    }
  }
  private chat() {
    const d = this.world.desk
    const b = d.current!,
      v = d.voice
    const review = !!b.draft && !v.busy && !b.active
    this.box(26, 25, 38, 38, 19, b.color)
    this.text(curve(b.name, 12), 82, 45, 36, ink, 310, false, true)
    this.text(d.status.label, 406, 45, 26, muted, 185)
    if (!v.busy && !review && !b.active)
      this.key(v.onPoint ? '指向即听 ✓' : '指向即听', 'autoVoice', 618, 16, 218, 60, v.onPoint)
    this.key('关闭', 'close', 849, 16, 164, 60)
    const lines: string[] = []
    const turns = review ? [{ role: 'user', content: b.draft }] : b.history
    for (const msg of turns) {
      const body = msg.content || (d.remote ? '在等 Grok Bot 回信，可能需要几分钟…' : '正在想…')
      for (const line of ((msg.role === 'user' ? '我　' : curve(b.name, 6) + '　') + body).split('\n')) {
        let buf = '',
          units = 0
        for (const c of line) {
          const n = c.charCodeAt(0) < 128 ? 0.6 : 1
          if (units + n > 23.5) {
            lines.push(buf)
            buf = ''
            units = 0
          }
          buf += c
          units += n
        }
        lines.push(buf)
      }
    }
    if (!lines.length) lines.push('点“开始说话”提问，停顿后自动结束收音。', '核对字幕后再发送。')
    this.maxOffset = Math.max(0, lines.length - 5)
    this.offset = Math.min(this.maxOffset, this.offset)
    const end = lines.length - this.offset
    this.box(22, 89, 996, 231, 24, '#edf3fc')
    lines
      .slice(Math.max(0, end - 5), end)
      .forEach((text, i) => this.text(text, 48, 119 + i * 43, 34, review ? blue : ink, 803))
    if (this.offset < this.maxOffset) this.key('上页', 'up', 869, 126, 129)
    if (this.offset) this.key('下页', 'down', 869, 214, 129)
    const error = v.error || b.error
    const caption = b.active ? '等待回复中…' : review ? '核对语音字幕，确认发送给 ' + curve(b.name, 10) : v.caption
    this.text(error || caption, 520, 361, 29, error ? '#a43829' : muted, 965, true)
    if (b.active) {
      this.key('停止等待', 'stop', 259, 416, 522, 92)
    } else if (v.busy) {
      this.key('取消', 'discard', 41, 424, 235, 86)
      if (v.phase === 'listening') {
        for (let j = 0; j < 13; j++) {
          const height = 9 + v.level * (22 + Math.abs(45 * Math.sin(j * 4 + v.elapsed * 6)))
          this.box(321 + j * 24, 467 - height / 2, 13, height, 6, '#ed5d55')
        }
        this.key('结束收音', 'finish', 665, 424, 333, 86, true)
      } else this.text(v.phase === 'decoding' ? '识别中…' : '等待授权…', 660, 466, 35, blue, 620, true)
    } else if (review) {
      this.key('放弃', 'discard', 32, 424, 224, 86)
      this.key('重说', 'record', 274, 424, 223, 86)
      this.key('确认发送', 'send', 515, 424, 492, 86, true)
    } else {
      // A large target can be aimed at with either a controller or a pinch.
      this.key('开始说话', 'record', 30, 395, 408, 112, true)
      const c = this.c
      c.strokeStyle = 'white'
      c.lineWidth = 5
      this.box(99, 422, 21, 37, 10, 'white')
      c.beginPath()
      c.arc(109.5, 448, 19, 0, Math.PI)
      c.moveTo(109.5, 467)
      c.lineTo(109.5, 479)
      c.stroke()
      if (d.status.mode === 'demo') {
        this.text('也可以试问', 479, 410, 26, muted, 490)
        this.key(QUICK[1], 'quick', 476, 440, 533, 68)
      } else {
        this.text('说完停顿，确认后发送', 740, 452, 31, muted, 526, true)
      }
    }
  }
  private paint() {
    const setup = this.place.phase !== 'placed'
    const h = setup ? 280 : this.creator ? 548 : this.choose >= 0 ? 308 : this.world.desk.current ? 548 : 176
    if (this.canvas.height !== h || !this.material.map) {
      this.canvas.height = h
      this.material.map?.dispose()
      const map = new T.CanvasTexture(this.canvas)
      map.colorSpace = T.SRGBColorSpace
      map.generateMipmaps = false
      map.minFilter = T.LinearFilter
      this.material.map = map
      this.material.needsUpdate = true
    }
    this.keys.length = 0
    this.c.clearRect(0, 0, width, h)
    this.box(0, 0, width, h, 42, 'rgba(252,253,255,.97)')
    if (setup) this.setup()
    else if (this.choose >= 0) this.picker()
    else if (this.world.desk.current) this.chat()
    else this.home()
    this.material.map.needsUpdate = true
    this.dirty = false
  }
  update(viewer: XRViewerPose) {
    const { phase, error, points } = this.place
    const { head, deskRoot, desk } = this.world
    const setup = phase !== 'placed'
    const next = phase + '|' + points.length + '|' + error
    if (this.layout !== next) {
      this.layout = next
      this.dirty = true
    }
    if (this.dirty) this.paint()
    const scene = setup ? 'guide' : desk.selected ? 'dialog' : 'desk'
    const base = this.mesh.position
    if (scene !== this.currentScene) {
      this.currentScene = scene
      this.origin.copy(head)
      const q = viewer.transform.orientation
      this.back.set(0, 0, 1).applyQuaternion(new T.Quaternion(q.x, q.y, q.z, q.w))
      this.back.y = 0
      if (this.back.lengthSq() < 0.01) this.back.set(0, 0, 1)
      this.back.normalize()
    }
    let size = 0.56
    if (setup) {
      // Freeze the instruction panel while aiming. It must not chase the gaze ray.
      base.copy(this.origin).addScaledVector(this.back, -0.73)
      base.y -= 0.045
      this.mesh.lookAt(this.origin)
    } else {
      const chat = !!desk.current || !!this.creator
      const distance = head.distanceTo(deskRoot.position)
      size = T.MathUtils.clamp(distance * (chat ? 0.87 : 0.71), chat ? 0.57 : 0.44, chat ? 0.83 : 0.7)
      const h = (size * this.canvas.height) / width
      base.set(0, 0.172 * desk.scale + h / 2 + 0.073, -desk.depth * 0.5 - 0.04)
      deskRoot.localToWorld(base)
      if (chat) base.y = Math.max(base.y, head.y - 0.07)
      this.mesh.lookAt(head)
    }
    this.mesh.scale.set(size, (size * this.canvas.height) / width, 1)
    this.mesh.updateMatrixWorld()
    this.updatePreview()
  }
  target(ray: T.Ray, at: T.Vector3) {
    normal.set(0, 0, 1).applyQuaternion(this.mesh.quaternion)
    if (!ray.intersectPlane(plane.setFromNormalAndCoplanarPoint(normal, this.mesh.position), at)) return ''
    const local = this.mesh.worldToLocal(at.clone())
    if (Math.abs(local.x) > 0.5 || Math.abs(local.y) > 0.5) return ''
    const x = (local.x + 0.5) * width,
      y = (0.5 - local.y) * this.canvas.height
    return this.keys.find(k => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h)?.action ?? 'panel'
  }
  highlight(action: string) {
    if (this.hover !== action) {
      this.hover = action
      this.dirty = true
    }
  }
  action(key: string, frame: XRFrame) {
    const desk = this.world.desk,
      b = desk.current
    this.dirty = true
    if (key === 'exit') {
      void frame.session.end()
      return
    }
    if (key === 'scan') {
      this.place.reset()
      return
    }
    if (key === 'manual') {
      this.place.startManual()
      return
    }
    if (key === 'undo') {
      this.place.undo()
      return
    }
    if (key === 'confirm') {
      this.place.confirm(frame)
      return
    }
    if (key === 'close') {
      desk.focus('')
      return
    }
    if (this.creator) {
      this.edit(key, this.creator)
      return
    }
    if (key === 'custom' && this.picking && desk.bots.length < LIMIT) {
      const index = desk.remote ? desk.bots.length : this.choose
      const palette = desk.remote ? ACCOUNT_COLORS : PALETTE
      const shape = SHAPES[index].id
      this.creator = {
        shape: index,
        state: 'edit',
        failure: '',
        automaticName: true,
        bot: {
          id: crypto.randomUUID(),
          shape,
          color: palette[index % palette.length],
          name: desk.suggestedName(shape),
          role: '生活助手',
        },
      }
      return
    }
    if (key === 'play' || key === 'back') {
      this.playMenu = key === 'play'
      return
    }
    if (key === 'bounce' || key === 'spin' || key === 'reset' || key === 'wave' || key === 'scatter') {
      desk.play(key)
      return
    }
    if (key === 'add') {
      desk.focus('')
      this.choose = 0
      return
    }
    if (key === 'prev' || key === 'next') {
      const n = desk.remote ? desk.available.length : SHAPES.length
      if (n) this.choose = (this.choose + n + (key === 'prev' ? -1 : 1)) % n
      return
    }
    if (key === 'spawn' && this.preview) {
      desk.add(this.preview)
      this.choose = -1
      return
    }
    if (!b) return
    if (key === 'up') this.offset = Math.min(this.maxOffset, this.offset + 4)
    if (key === 'down') this.offset = Math.max(0, this.offset - 4)
    if (key === 'stop') b.active?.abort()
    if (b.active) return
    if (key === 'record') void desk.voice.start()
    if (key === 'finish') desk.voice.stop()
    if (key === 'discard') desk.voice.discard()
    if (key === 'autoVoice') desk.voice.onPoint = !desk.voice.onPoint
    if (key === 'send') desk.voice.commit()
    if (key === 'quick' && desk.status.mode === 'demo') void desk.send(b, QUICK[1])
  }
  dispose() {
    this.model?.root.removeFromParent()
    this.model?.dispose()
    this.world.desk.listeners.delete(this.redraw)
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.material.map?.dispose()
    this.material.dispose()
  }
}
