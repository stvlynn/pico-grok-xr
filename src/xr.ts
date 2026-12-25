import * as T from 'three'
import type { World } from './world'
import { Placement, position, rotation } from './placement'
import { SpatialPanel } from './spatial-panel'
import { HandMask } from './hand-mask'
import { Motion } from './pointer'
import { DEPTH, WIDTH } from './model'

const zero = new T.Vector3()
const transform = new T.Matrix4()
const hitPoint = new T.Vector3()
const desktopRay = new T.Ray()
const target = new T.Vector3()
const localTip = new T.Vector3()
type Grip = {
  id: string
  distance: number
  start: T.Vector3
  offset: T.Vector3
  near: boolean
  time: number
  samples: Motion
  dragged: boolean
  wrist: number
  rotation: number
}

class Hand {
  readonly ray = new T.Ray()
  readonly indexRay = new T.Ray()
  readonly index = new T.Vector3()
  readonly lastTip = new T.Vector3()
  readonly control = new T.Vector3()
  readonly beam = new T.Mesh(
    new T.CylinderGeometry(0.001, 0.001, 1, 6).rotateX(Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xeaffff, transparent: true, opacity: 0.52, depthWrite: false }),
  )
  readonly dot = new T.Mesh(
    new T.SphereGeometry(0.005, 16, 8),
    new T.MeshBasicMaterial({ color: 0x4feaff, depthTest: false }),
  )
  readonly progress = new T.Mesh(
    new T.RingGeometry(0.013, 0.016, 48),
    new T.MeshBasicMaterial({ color: 0x58fff0, depthTest: false, side: T.DoubleSide }),
  )
  readonly group = new T.Group()
  readonly mask?: HandMask
  wrist = 0
  hover = ''
  dwell = 0
  fired = false
  down = false
  joint = false
  pinch = false
  pointing = false
  grip?: Grip
  silence = 0
  lastTouch = -1
  tipTime = -1
  constructor(
    readonly source: XRInputSource,
    readonly world: World,
  ) {
    this.group.add(this.beam, this.dot, this.progress)
    if (source.hand) {
      this.mask = new HandMask()
      this.group.add(this.mask.root)
    }
    this.dot.renderOrder = 20
    this.progress.renderOrder = 20
    this.group.visible = false
    world.scene.add(this.group)
  }
  pulse(strength: number, duration: number) {
    if (this.joint || this.world.desk.reduced) return
    const pad = this.source.gamepad as
      (Gamepad & { hapticActuators?: { pulse: (s: number, ms: number) => Promise<boolean> }[] }) | undefined
    try {
      const actuator = pad?.hapticActuators?.[0]
      if (actuator?.pulse) void actuator.pulse(strength, duration).catch(() => {})
      else if (pad?.vibrationActuator?.playEffect)
        void pad.vibrationActuator
          .playEffect('dual-rumble', {
            duration,
            strongMagnitude: strength * 0.6,
            weakMagnitude: strength,
          })
          .catch(() => {})
    } catch {
      /* Feedback is optional and can be revoked during the session. */
    }
  }
  pose(frame: XRFrame, space: XRReferenceSpace) {
    const input = this.source
    const rayPose = frame.getPose(input.targetRaySpace, space)
    if (rayPose) {
      const pose = rayPose.transform
      this.ray.origin.copy(position(pose.position))
      this.ray.direction.set(0, 0, -1).applyQuaternion(rotation(pose.orientation))
    }
    this.joint = false
    this.pointing = false
    if (input.hand && frame.getJointPose) {
      const read = (name: XRHandJoint) => {
        const joint = input.hand?.get(name)
        return joint ? frame.getJointPose?.(joint, space) : undefined
      }
      const i = read('index-finger-tip'),
        thumb = read('thumb-tip'),
        knuckle = read('index-finger-phalanx-proximal')
      if (!i || !thumb || !knuckle) return false
      this.joint = true
      this.index.copy(position(i.transform.position))
      this.indexRay.origin.copy(position(knuckle.transform.position))
      const length = this.indexRay.direction.subVectors(this.index, this.indexRay.origin).length()
      if (length < 0.008) return false
      this.indexRay.direction.normalize()
      const other = position(thumb.transform.position)
      this.pinch = this.index.distanceTo(other) < (this.pinch ? 0.034 : 0.022)
      this.control.lerpVectors(this.index, other, 0.5)
      const wrist = read('wrist'),
        middle = read('middle-finger-tip')
      const pinky = read('pinky-finger-phalanx-proximal')
      if (pinky) {
        const width = position(pinky.transform.position).sub(this.indexRay.origin)
        if (Math.hypot(width.x, width.y) > 0.022) this.wrist = Math.atan2(width.y, width.x)
      }
      const curled =
        !wrist ||
        !middle ||
        this.index.distanceTo(position(wrist.transform.position)) >
          position(middle.transform.position).distanceTo(position(wrist.transform.position)) + 0.017
      this.pointing = !this.pinch && length > 0.048 && curled
      if (!rayPose) this.ray.copy(this.indexRay)
      this.mask?.update(frame, space, input.hand)
      this.index.y -= T.MathUtils.clamp(i.radius || 0.007, 0.004, 0.013)
    } else if (rayPose) {
      this.ray.at(0.075, this.index)
      this.control.copy(this.index)
    } else return false
    return true
  }
  show(to: T.Vector3, direct: boolean, percent: number, hot: boolean) {
    this.group.visible = true
    this.dot.position.copy(to)
    this.dot.material.color.set(hot ? 0x5cfff1 : 0xffffff)
    this.dot.scale.setScalar(direct ? 1.4 : 1)
    this.beam.visible = !direct
    if (!direct) {
      this.beam.position.lerpVectors(this.ray.origin, to, 0.5)
      this.beam.scale.z = this.ray.origin.distanceTo(to)
      this.beam.lookAt(to)
    }
    this.progress.visible = percent > 0 && percent < 1
    if (this.progress.visible) {
      this.progress.position.copy(to)
      this.progress.lookAt(this.world.head)
      this.progress.geometry.setDrawRange(0, Math.ceil(percent * 48) * 6)
    }
  }
  end(cancel: boolean) {
    const grip = this.grip
    if (!grip) return
    const w = this.world
    const tap = !cancel && !grip.dragged && w.time - grip.time < 0.4
    const velocity = cancel || tap ? zero : grip.samples.velocity(w.time)
    w.desk.physics.release(grip.id, velocity)
    if (!cancel && Math.abs(grip.rotation) > 0.22)
      w.desk.physics.spin(grip.id, T.MathUtils.clamp(-grip.rotation * 14, -22, 22))
    if (!cancel && grip.dragged) this.pulse(Math.min(0.4, 0.07 + 0.11 * velocity.length()), 24)
    if (tap) w.desk.focus(grip.id)
    this.grip = undefined
    w.interact()
  }
  lost() {
    this.end(true)
    this.group.visible = false
    this.dwell = 0
    this.hover = ''
    this.down = this.pinch = false
    this.tipTime = -1
  }
  dispose() {
    this.lost()
    this.mask?.dispose()
    this.group.removeFromParent()
    for (const part of [this.beam, this.dot, this.progress]) {
      part.geometry.dispose()
      part.material.dispose()
    }
  }
}

export class MixedReality {
  private session?: XRSession
  private panel?: SpatialPanel
  private place?: Placement
  private space?: XRReferenceSpace
  private readonly hands = new Map<XRInputSource, Hand>()
  private readonly pressed = new Set<XRInputSource>()
  private readonly pulses = new Set<XRInputSource>()
  private requesting = false
  private message = ''
  private readonly status = document.createElement('output')
  constructor(readonly world: World) {
    this.status.className = 'sr'
    this.status.id = 'mr-status'
    this.status.setAttribute('aria-live', 'polite')
    document.body.append(this.status)
    world.desk.listeners.add(change => {
      if (change === 'voice') this.status.dataset.voice = world.desk.voice.phase
    })
  }
  async supported() {
    try {
      return !!(isSecureContext && (await navigator.xr?.isSessionSupported('immersive-ar')))
    } catch {
      return false
    }
  }
  async start() {
    if (this.requesting || this.session) return
    if (!navigator.xr || !isSecureContext) throw Error('请用 PICO 浏览器，通过 HTTPS 或本机地址打开。')
    this.requesting = true
    const w = this.world
    try {
      const session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['local'],
        optionalFeatures: ['local-floor', 'hand-tracking', 'plane-detection', 'hit-test', 'anchors'],
      })
      this.session = session
      session.addEventListener('end', this.finished)
      if (session.environmentBlendMode === 'opaque') throw Error('当前设备没有启用透视，请打开透视后再试。')
      session.addEventListener('selectstart', this.down)
      session.addEventListener('selectend', this.up)
      session.addEventListener('visibilitychange', this.visibility)
      w.desk.focus('')
      w.setMode('ar')
      w.deskRoot.visible = false
      document.documentElement.classList.add('immersive')
      await w.renderer.xr.setSession(session)
      if (this.session !== session) return
      this.space = w.renderer.xr.getReferenceSpace()!
      this.place = new Placement(w, this.space, session)
      this.panel = new SpatialPanel(w, this.place)
    } catch (e) {
      if (this.session) {
        try {
          await this.session.end()
        } catch {
          this.finished()
        }
      }
      if (e instanceof DOMException)
        throw Error(
          e.name === 'NotAllowedError'
            ? '透视或手部追踪权限未获允许。请在 PICO 浏览器中检查授权。'
            : '未能进入透视，请检查 PICO 浏览器的 WebXR 支持。',
        )
      throw e
    } finally {
      this.requesting = false
    }
  }
  private readonly down = (e: XRInputSourceEvent) => {
    this.pressed.add(e.inputSource)
    this.pulses.add(e.inputSource)
  }
  private readonly up = (e: XRInputSourceEvent) => {
    this.pressed.delete(e.inputSource)
  }
  private visibility = () => {
    if (this.session?.visibilityState !== 'visible') this.cancelInput()
  }
  private cancelInput() {
    if (this.world.desk.voice.busy) this.world.desk.voice.cancel()
    this.pressed.clear()
    this.pulses.clear()
    for (const h of this.hands.values()) h.lost()
    this.world.desk.hover = ''
    this.world.pointerActive = false
  }
  private finished = () => {
    if (!this.session) return
    this.session.removeEventListener('selectstart', this.down)
    this.session.removeEventListener('selectend', this.up)
    this.session.removeEventListener('visibilitychange', this.visibility)
    this.session.removeEventListener('end', this.finished)
    this.session = undefined
    this.cancelInput()
    for (const hand of this.hands.values()) hand.dispose()
    this.hands.clear()
    this.place?.dispose()
    this.panel?.dispose()
    this.place = undefined
    this.panel = undefined
    this.space = undefined
    const w = this.world
    w.deskRoot.visible = true
    w.desk.voice.onPoint = false
    w.desk.focus('')
    w.desk.fit(WIDTH, DEPTH)
    w.dwell = 0
    this.message = ''
    this.status.textContent = ''
    document.documentElement.classList.remove('immersive')
    // Let Three restore the non-XR render target and canvas before resizing.
    queueMicrotask(() => w.setMode('screen'))
  }
  step(dt: number, frame: XRFrame) {
    const { space, session, place, panel, world: w } = this
    if (!space || !session || !place || !panel || frame.session !== session) return
    const viewer = frame.getViewerPose(space)
    if (!viewer || session.visibilityState !== 'visible') {
      this.message = '定位已暂停'
      this.status.textContent = this.message
      this.cancelInput()
      w.deskRoot.visible = false
      return
    }
    w.head.copy(position(viewer.transform.position))
    place.update(frame, viewer, dt)
    panel.update(viewer)
    transform.copy(w.deskRoot.matrixWorld).invert()
    w.desk.hover = ''
    w.pointerActive = false
    w.dwell = 0
    let hovered = ''
    const sources = Array.from(session.inputSources)
    for (const [src, h] of this.hands)
      if (!sources.includes(src)) {
        h.dispose()
        this.hands.delete(src)
      }
    for (const src of sources) {
      let h = this.hands.get(src)
      if (!h) {
        h = new Hand(src, w)
        this.hands.set(src, h)
      }
      let tracked = false
      try {
        tracked = h.pose(frame, space)
      } catch {
        /* Reference space or input source changed during this frame. */
      }
      if (!tracked) {
        h.silence += dt
        h.group.visible = false
        if (h.silence > 0.1) h.lost()
        continue
      }
      h.silence = 0
      const down = h.joint
        ? h.pinch
        : this.pressed.has(src) || this.pulses.has(src) || !!src.gamepad?.buttons[0]?.pressed
      const pressed = down && !h.down
      h.down = down
      if (place.phase !== 'placed' || !w.deskRoot.visible) h.end(true)
      if (h.grip) {
        if (!down) h.end(false)
        else this.move(h)
        h.show(h.control, true, 0, true)
        continue
      }
      // Contact within a few centimetres of a toy takes precedence over a
      // panel farther down the same ray. Ray-only grabs still work at a distance.
      const touching =
        !panel.picking &&
        place.phase === 'placed' &&
        w.deskRoot.visible &&
        w.desk.bots.some(
          b =>
            localTip.copy(h.index).applyMatrix4(transform).distanceTo(w.desk.physics.body(b.id)!.position) <
            b.radius + 0.023,
        )
      const ui = touching ? '' : panel.target(h.ray, hitPoint)
      if (ui) {
        hovered = ui
        h.show(hitPoint, false, 0, true)
        h.dwell = 0
        if (pressed && ui !== 'panel') {
          h.pulse(0.13, 18)
          panel.action(ui, frame)
        }
        continue
      }
      if (place.phase !== 'placed') {
        h.show(h.index, true, 0, true)
        if (pressed) {
          if (place.phase === 'manual') place.sample(h.index)
          else if (place.phase === 'review') place.confirm(frame)
          else place.startManual()
        }
        continue
      }
      if (!w.deskRoot.visible || panel.picking) {
        h.show(h.index, true, 0, false)
        continue
      }
      this.interact(h, dt, pressed)
    }
    this.pulses.clear()
    panel.highlight(hovered)
    const phase = place.phase
    const msg =
      phase === 'scan'
        ? '识别桌面'
        : phase === 'review'
          ? '确认桌面'
          : phase === 'manual'
            ? '手动标定 ' + (place.points.length + 1)
            : '已放置 ' +
              Math.round(w.desk.width * 100) +
              ' × ' +
              Math.round(w.desk.depth * 100) +
              ' cm' +
              (w.desk.current ? ' · 对话 ' + w.desk.current.name : '') +
              w.desk.bots
                .filter(b => w.desk.physics.body(b.id)?.held)
                .map(b => ' · 拿起 ' + b.name)
                .join('')
    if (msg !== this.message) {
      this.message = msg
      this.status.textContent = msg
    }
  }
  private move(h: Hand) {
    const w = this.world,
      g = h.grip!
    if (g.near) target.copy(h.control)
    else h.ray.at(g.distance, target)
    target.applyMatrix4(transform).add(g.offset)
    if (h.joint) {
      const delta = h.wrist - g.wrist
      const twist = Math.atan2(Math.sin(delta), Math.cos(delta))
      if (Math.abs(twist) < 0.55) g.rotation += twist
      g.wrist = h.wrist
      if (Math.abs(g.rotation) > 0.22) w.desk.physics.spin(g.id, T.MathUtils.clamp(-g.rotation * 6, -9, 9))
    }
    if (target.distanceTo(g.start) > 0.019 || Math.abs(g.rotation) > 0.22) g.dragged = true
    g.samples.push(w.time, target)
    w.desk.physics.move(g.id, target)
    w.desk.hover = g.id
    w.cursor.copy(target)
    w.pointerActive = true
    w.lastActive = w.time
  }
  private interact(h: Hand, dt: number, pressed: boolean) {
    const w = this.world,
      d = w.desk
    localTip.copy(h.index).applyMatrix4(transform)
    let id = '',
      near = false,
      best = Infinity
    for (const bot of d.bots) {
      const p = d.physics.body(bot.id)!
      if (p.held) continue
      const edge = localTip.distanceTo(p.position) - bot.radius
      if (edge < 0.023 && edge < best) {
        id = bot.id
        near = true
        best = edge
      }
    }
    desktopRay.copy(h.ray).applyMatrix4(transform)
    if (!id && h.pointing) {
      const finger = new T.Ray().copy(h.indexRay).applyMatrix4(transform)
      id = w.hit(finger, 1.12)
      if (id) desktopRay.copy(finger)
    }
    if (!id) id = w.hit(desktopRay, 1.13)
    const body = d.physics.body(id)
    if (id !== h.hover) {
      h.dwell = 0
      h.fired = false
      h.hover = id
    }
    if (id && body && !body.held) {
      d.hover = id
      w.pointerActive = true
      w.lastActive = w.time
      w.cursor.copy(localTip)
      const range = body.position.distanceTo(desktopRay.origin)
      if (!h.down && h.pointing && !h.fired && !d.voice.busy && d.selected !== id) {
        h.dwell += dt
        w.dwell = Math.min(h.dwell / 0.85, 1)
        if (h.dwell >= 0.85) {
          d.focus(id)
          h.fired = true
          h.dwell = 0
          if (d.voice.onPoint && !d.current?.draft) void d.voice.start()
        }
      } else h.dwell = 0
      if (pressed) {
        const offset = body.position.clone()
        const pivot = near ? h.control.clone().applyMatrix4(transform) : desktopRay.at(range, new T.Vector3())
        h.grip = {
          id,
          distance: range,
          near,
          offset: offset.sub(pivot),
          start: body.position.clone(),
          samples: new Motion(),
          time: w.time,
          dragged: false,
          wrist: h.wrist,
          rotation: 0,
        }
        h.grip.samples.push(w.time, body.position)
        d.physics.grab(id, body.position)
        h.pulse(0.25, 34)
        w.interact()
      } else if (!h.down) {
        // An open-hand sweep nudges the nearest toy without initiating a chat.
        if (
          near &&
          best < 0.004 &&
          h.joint &&
          !h.pointing &&
          w.time - h.lastTouch > 0.32 &&
          w.time - h.tipTime < 0.065
        ) {
          const v = target.subVectors(localTip, h.lastTip).divideScalar(Math.max(0.008, w.time - h.tipTime))
          const toward = body.position.clone().sub(localTip).normalize()
          if (v.dot(toward) > 0.29) {
            v.y = Math.max(0.19, v.y)
            d.physics.toss(id, v.clampLength(0.35, 1.9))
            w.interact()
            h.lastTouch = w.time
          }
        }
        const axis = h.source.gamepad?.axes[2] ?? 0
        if (Math.abs(axis) > 0.32) d.physics.spin(id, axis * 18)
      }
      const r = d.bots.find(b => b.id === id)!.radius
      if (near) hitPoint.copy(h.index)
      else desktopRay.at(Math.max(0.025, range - r), hitPoint).applyMatrix4(w.deskRoot.matrixWorld)
      h.show(hitPoint, near, h.dwell / 0.85, true)
    } else {
      if (h.joint) h.show(h.index, true, 0, false)
      else h.show(h.ray.at(0.39, hitPoint), false, 0, false)
    }
    h.lastTip.copy(localTip)
    h.tipTime = w.time
  }
}
