import * as T from 'three'
import { lighting } from './environment'
import { createAvatar, type AvatarMood } from './avatar'
import { type Bot, type Desk, seedOf, WIDTH, DEPTH } from './model'

const restPose = new T.Quaternion()
const yAxis = new T.Vector3(0, 1, 0)
const xAxis = new T.Vector3(1, 0, 0)
const temp = new T.Vector3()
const point = new T.Vector3()
const clamp = T.MathUtils.clamp

function penumbra() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [r, a] of [
    [0, 0.85],
    [0.32, 0.68],
    [0.56, 0.36],
    [0.76, 0.12],
    [1, 0],
  ])
    g.addColorStop(r, 'rgba(255,255,255,' + a + ')')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  return new T.CanvasTexture(canvas)
}
const patch = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
const hoop = new T.RingGeometry(0.942, 1, 64).rotateX(-Math.PI / 2)
const tagMesh = new T.PlaneGeometry(0.104, 0.036)
class Toy {
  readonly figure
  readonly group = new T.Group()
  readonly shadow
  readonly contact
  readonly ring
  readonly xrLabel
  private key: string
  private lastText = ''
  private canvas = document.createElement('canvas')
  readonly projected = new T.Vector3()
  constructor(
    readonly bot: Bot,
    texture: T.Texture,
  ) {
    this.key = bot.shape + bot.color
    this.figure = createAvatar(bot.shape, bot.color, seedOf(bot.id))
    this.figure.root.scale.setScalar(bot.radius)
    const shadow = (color: string) =>
      new T.Mesh(patch, new T.MeshBasicMaterial({ map: texture, color, transparent: true, depthWrite: false }))
    this.shadow = shadow('#624537')
    this.contact = shadow('#4c352a')
    this.ring = new T.Mesh(
      hoop,
      new T.MeshBasicMaterial({ color: bot.color, transparent: true, depthWrite: false }),
    )
    this.canvas.width = 384
    this.canvas.height = 132
    const map = new T.CanvasTexture(this.canvas)
    map.colorSpace = T.SRGBColorSpace
    this.xrLabel = new T.Mesh(
      tagMesh,
      new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: T.DoubleSide }),
    )
    this.xrLabel.visible = false
    this.group.add(this.shadow, this.contact, this.ring, this.figure.root, this.xrLabel)
  }
  matches(bot: Bot) {
    return this.bot === bot && this.key === bot.shape + bot.color
  }
  label(hearing: boolean) {
    const bot = this.bot
    const title = hearing
      ? '正在听…'
      : bot.active
        ? '回复中…'
        : bot.unread
          ? '新消息'
          : Array.from(bot.name).slice(0, 7).join('')
    if (this.lastText === title) return
    const ctx = this.canvas.getContext('2d')!
    this.lastText = title
    ctx.clearRect(0, 0, 384, 132)
    ctx.font = 'bold 62px system-ui,sans-serif'
    const w = Math.min(380, ctx.measureText(title).width + 94)
    ctx.fillStyle = 'rgba(255,255,255,.92)'
    ctx.beginPath()
    ctx.roundRect(192 - w / 2, 5, w, 122, 61)
    ctx.fill()
    ctx.fillStyle = '#172338'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(title, 192, 68, 334)
    this.xrLabel.material.map!.needsUpdate = true
  }
  dispose() {
    this.group.removeFromParent()
    this.figure.dispose()
    this.shadow.material.dispose()
    this.contact.material.dispose()
    this.ring.material.dispose()
    this.xrLabel.material.map?.dispose()
    this.xrLabel.material.dispose()
  }
}

export class World {
  readonly scene = new T.Scene()
  readonly camera = new T.PerspectiveCamera(30, 1, 0.018, 45)
  readonly renderer: T.WebGLRenderer
  readonly deskRoot = new T.Group()
  readonly toys = new Map<string, Toy>()
  readonly shadowTexture = penumbra()
  readonly cursor = new T.Vector3(0, 0, 0)
  readonly head = new T.Vector3()
  readonly localEye = new T.Vector3()
  readonly view = { width: 0, height: 0, offset: 0 }
  mode: 'screen' | 'ar' = 'screen'
  private pan = 0
  private persistAfter = 0
  time = 0
  dwell = 0
  lastActive = 0
  pointerActive = false

  constructor(
    readonly desk: Desk,
    readonly canvas: HTMLCanvasElement,
  ) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.xr.enabled = true
    this.renderer.xr.setReferenceSpaceType('local')
    this.renderer.setClearColor(0x000000, 0)
    this.scene.add(this.deskRoot)
    this.sync()
    lighting(this.scene)
    this.resize()
    addEventListener('resize', () => this.resize())
    desk.listeners.add(type => {
      if (type === 'roster') this.sync()
      if (type !== 'chat') this.lastActive = this.time
      if (type === 'focus') this.resize()
    })
  }
  get xr() {
    return this.mode !== 'screen'
  }
  sync() {
    for (const [id, toy] of this.toys) {
      const bot = this.desk.bots.find(b => b.id === id)
      if (!bot || !toy.matches(bot)) {
        toy.dispose()
        this.toys.delete(id)
      }
    }
    for (const bot of this.desk.bots)
      if (!this.toys.has(bot.id)) {
        const toy = new Toy(bot, this.shadowTexture)
        this.toys.set(bot.id, toy)
        this.deskRoot.add(toy.group)
      }
  }
  resize() {
    if (this.xr || this.renderer.xr.isPresenting) return
    const w = window.innerWidth,
      h = window.innerHeight
    if (this.view.width !== w || this.view.height !== h) {
      this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2, Math.max(1, 2100 / w)))
      this.renderer.setSize(w, h, false)
    }
    const portrait = w / h < 0.84
    const width = portrait ? 0.62 : WIDTH,
      depth = portrait ? 1.06 : DEPTH
    if (this.desk.width !== width || this.desk.depth !== depth) this.desk.fit(width, depth, 1)
    this.view.width = w
    this.view.height = h
    this.view.offset = this.desk.selected && w >= 850 ? Math.min(w * 0.37, 414) : 0
    this.positionCamera()
  }
  positionCamera() {
    const { width: w, height: h } = this.view
    const usable = w - this.pan,
      aspect = usable / h,
      d = 1.68
    const angle = T.MathUtils.lerp(0.84, 0.534, clamp((aspect - 0.6) / 0.75, 0, 1))
    const worldHeight = w / h < 0.84 ? Math.max(1.34, 0.755 / aspect) : Math.max(0.835, 1.29 / aspect)
    this.camera.position.set(0, d * Math.sin(angle), d * Math.cos(angle))
    this.camera.rotation.set(-angle, 0, 0)
    this.camera.fov = T.MathUtils.radToDeg(2 * Math.atan(worldHeight / (d * 2)))
    this.camera.aspect = w / h
    this.camera.setViewOffset(w, h, this.pan * 0.5, -h * (aspect < 0.85 ? 0.014 : 0.055), w, h)
    this.camera.updateMatrixWorld()
    this.head.copy(this.camera.position)
  }
  // All input is transformed into the same metre-scale, Y-up tabletop space.
  hit(ray: T.Ray, padding = 1.12) {
    let found = '',
      nearest = Infinity
    for (const b of this.desk.bots) {
      const center = this.desk.physics.body(b.id)!.position
      const dist = ray.direction.dot(temp.subVectors(center, ray.origin))
      const axial = ray.distanceSqToPoint(center)
      const square = (b.radius * padding) ** 2
      if (axial <= square) {
        const depth = dist - Math.sqrt(square - axial)
        if (dist > 0 && depth < nearest) {
          found = b.id
          nearest = depth
        }
      }
    }
    return found
  }
  interact() {
    this.lastActive = this.time
    this.desk.greet = false
    this.desk.dirty = true
  }
  setMode(mode: World['mode']) {
    this.mode = mode
    this.desk.hover = ''
    this.pointerActive = false
    if (!this.xr) {
      this.deskRoot.position.setScalar(0)
      this.deskRoot.quaternion.identity()
      this.deskRoot.updateMatrixWorld()
      this.resize()
    } else {
      this.camera.clearViewOffset()
      this.camera.position.setScalar(0)
      this.camera.quaternion.identity()
      this.camera.updateMatrixWorld()
    }
  }
  step(dt: number) {
    this.time += dt
    const d = this.desk
    if (!this.xr) {
      this.pan = T.MathUtils.damp(this.pan, this.view.offset, d.reduced ? 1000 : 16, dt)
      if (Math.abs(this.view.offset - this.pan) < 0.15) this.pan = this.view.offset
      this.positionCamera()
    }
    this.deskRoot.updateWorldMatrix(true, false)
    this.deskRoot.worldToLocal(this.localEye.copy(this.head))
    const { width: w, height: h } = this.view
    d.physics.step(dt)
    if (d.dirty) this.persistAfter = this.time + 1.85
    d.dirty = false
    let moving = false
    for (const [id, toy] of this.toys) {
      const b = toy.bot,
        p = d.physics.body(id)!,
        r = b.radius,
        pos = p.position
      const lift = Math.max(0, pos.y - r)
      const speed = p.velocity.length()
      if (speed > 0.04 || p.held) moving = true
      const focus = d.hover === id,
        active = d.selected === id
      const listening = active && d.voice.phase === 'listening'
      const mood: AvatarMood = p.held
        ? 'held'
        : b.active
          ? b.history.at(-1)?.content
            ? 'speaking'
            : 'thinking'
          : b.happy > 0
            ? 'happy'
            : b.error
              ? 'error'
              : focus || active
                ? 'hover'
                : this.time - this.lastActive > 60
                  ? 'sleep'
                  : 'idle'
      b.happy = Math.max(0, b.happy - dt)
      // Idle companions briefly watch a moving neighbour. The eyes follow a
      // deliberate hand first. A listening Bot looks back towards the speaker.
      let look = this.pointerActive ? this.cursor : undefined
      if (!look && !active && !d.reduced && mood === 'idle' && speed < 0.16) {
        let closest = (d.scale * 0.51) ** 2
        for (const other of d.bots) {
          if (other === b) continue
          const neighbour = d.physics.body(other.id)!
          if (!neighbour.held && neighbour.velocity.lengthSq() < 0.38) continue
          const distance = neighbour.position.distanceToSquared(pos)
          if (distance < closest) {
            closest = distance
            look = neighbour.position
          }
        }
      }
      const gazeX = look && !listening ? ((look.x - pos.x) * 2.1) / d.scale : 0
      const gazeY = look && !listening ? ((look.y - pos.y - look.z + pos.z) * 1.5) / d.scale : 0
      const root = toy.figure.root
      root.position.copy(pos)
      root.scale.setScalar(r * (listening && !d.reduced ? 1 + 0.034 * d.voice.level : 1))
      const yaw = Math.atan2(this.localEye.x - pos.x, this.localEye.z - pos.z)
      const pitch = clamp(
        Math.atan2(this.localEye.y - pos.y, Math.hypot(this.localEye.x - pos.x, this.localEye.z - pos.z)) * 0.68,
        -0.24,
        0.64,
      )
      restPose.setFromAxisAngle(yAxis, yaw)
      root.quaternion.setFromAxisAngle(xAxis, -pitch).premultiply(restPose).premultiply(p.quaternion)
      toy.figure.update(dt, {
        mood,
        speed,
        impact: p.impact,
        gazeX: clamp(gazeX, -1, 1),
        gazeY: clamp(gazeY, -1, 1),
        progress: focus ? this.dwell : 0,
        reduced: d.reduced,
      })
      const length = r * 2.9 + lift * 0.52
      toy.shadow.scale.set(length * 1.24, 1, length)
      toy.shadow.rotation.y = 0.39
      toy.shadow.position.set(pos.x + 0.029 * d.scale + lift * 0.07, 0.001, pos.z - 0.015 * d.scale)
      toy.shadow.material.opacity = 0.215 / (1 + lift * 9)
      toy.contact.position.set(pos.x, 0.0011, pos.z)
      toy.contact.scale.set(r * 2, 1, r * 1.69)
      toy.contact.material.opacity = 0.54 * Math.exp(-lift * 30)
      toy.ring.visible = focus || active || p.held
      toy.ring.position.set(pos.x, 0.002, pos.z)
      toy.ring.scale.setScalar(
        r * (1.16 + (focus ? 0.06 : 0) + this.dwell * 0.13 + (listening ? 0.17 * d.voice.level : 0)),
      )
      toy.ring.material.opacity = p.held ? 0.95 : 0.72
      toy.xrLabel.visible = this.xr && (d.names || focus || b.unread) && !p.held
      if (this.xr && toy.xrLabel.visible) {
        toy.label(listening)
        toy.xrLabel.position.copy(pos)
        toy.xrLabel.scale.setScalar(clamp(d.scale, 0.57, 1))
        toy.xrLabel.position.y += r + 0.045 * clamp(d.scale, 0.57, 1)
        toy.xrLabel.lookAt(this.head)
      }
      if (!this.xr) {
        toy.projected.copy(pos).project(this.camera)
        toy.projected.x = (toy.projected.x + 1) * 0.5 * w
        toy.projected.y = (1 - toy.projected.y) * 0.5 * h
        const edge = point.copy(pos).addScaledVector(xAxis, r).project(this.camera)
        toy.projected.z = Math.abs((edge.x + 1) * 0.5 * w - toy.projected.x)
      }
    }
    if (this.persistAfter && this.time > this.persistAfter && !moving) {
      this.persistAfter = 0
      d.persist()
    }
  }
}
