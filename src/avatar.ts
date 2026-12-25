import { Group, MathUtils, Mesh, type BufferGeometry, type Material } from 'three'
import { makeEye, makeMouth } from './avatar/face'
import { sculpt } from './avatar/sculpt'

export { SHAPES } from './avatar/sculpt'

export type AvatarMood = 'idle' | 'hover' | 'held' | 'thinking' | 'speaking' | 'happy' | 'sleep' | 'error'
export interface AvatarState {
  mood: AvatarMood
  gazeX: number
  gazeY: number
  speed: number
  impact: number
  progress?: number
  reduced?: boolean
}

// A short substep keeps the spring stable through individual missed XR frames.
class Spring {
  value = 0
  velocity = 0

  step(dt: number, target: number, frequency: number, damping = 0.77) {
    const n = Math.ceil(dt * 120)
    for (let i = 0; i < n; i++) {
      const force = (target - this.value) * frequency - 2 * damping * this.velocity
      this.velocity += force * frequency * (dt / n)
      this.value += this.velocity * (dt / n)
    }
    return this.value
  }
}

const unit = (value: number) => MathUtils.clamp(value, 0, 1)

/** Unit-sized toy facing +Z. The caller owns root's physical transform. */
export function createAvatar(shape: string, color: string, seed: number) {
  const root = new Group(),
    pose = new Group()
  const { body, ornament, dark, eyes: eyeLine, onFace } = sculpt(shape, color)
  const left = makeEye(dark),
    right = left.clone(),
    mouth = makeMouth(dark)
  left.name = 'left'
  right.name = 'right'
  mouth.name = 'mouth'
  pose.add(body, left, right, mouth, ornament)
  root.add(pose)

  // Keep identities stable across reloads, but never synchronize the whole desk.
  let randomState = Math.imul(seed ^ 0x64f009ad, 0x45d9f3b)
  const random = () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0
    return randomState / 0x100000000
  }
  const phase = random() * Math.PI * 2,
    tempo = 0.91 + 0.2 * random()
  const lean = random() < 0.5 ? -1 : 1
  const spacing = 0.268 + 0.029 * random(),
    openness = 0.93 + 0.14 * random()
  const lookX = new Spring(),
    lookY = new Spring(),
    tilt = new Spring()
  const headX = new Spring(),
    headY = new Spring(),
    ponder = new Spring()
  const size = new Spring(),
    smile = new Spring(),
    surprise = new Spring()
  const stretch = new Spring(),
    attention = new Spring(),
    sleepy = new Spring()
  const worried = new Spring(),
    jaw = new Spring()
  let clock = 0,
    age = 0,
    prev: AvatarMood = 'idle',
    lastImpact = 0
  let blink = 0.9 + 4.4 * random(),
    glance = 0.85 + random()
  let idleX = 0,
    idleY = 0

  function update(deltaSeconds: number, state: AvatarState) {
    const { mood, reduced = false } = state
    const dt = MathUtils.clamp(deltaSeconds, 0, 0.1)
    const moving = reduced ? 0 : 1
    clock += dt
    age = prev === mood ? age + dt : 0
    prev = mood
    const t = tempo * clock + phase
    const held = mood === 'held',
      thinking = mood === 'thinking',
      speaking = mood === 'speaking'
    const speed = unit(state.speed / 1.85) * moving
    const contact = Math.max(0, unit(state.impact) - lastImpact) * moving
    lastImpact = unit(state.impact)
    const focus = attention.step(dt, mood === 'hover' ? 1 : 0, 18)
    const deciding = ponder.step(dt, thinking ? 1 : 0, 14)
    const sleep = unit(sleepy.step(dt, mood === 'sleep' ? 1 : 0, 8))
    const happy = unit(smile.step(dt, mood === 'happy' ? 1 : 0, 21))
    const error = unit(worried.step(dt, mood === 'error' ? 1 : 0, 16))
    const lift = unit(state.progress ?? 0) * focus
    const wonder = surprise.step(dt, held ? 1 : speed * 0.58, 19)
    const syllable = moving * (0.22 * Math.sin(27 * t) + 0.18 * Math.sin(16.4 * t))
    const opening = unit(jaw.step(dt, speaking ? 0.58 + syllable : wonder * 0.7, 34))

    if (clock > glance) {
      glance = clock + 1.5 + 3 * random()
      idleX = random() - 0.5
      idleY = random() - 0.5
    }
    if (clock > blink + 0.193) {
      blink = clock + (random() < 0.13 ? 0.11 : 2.1 + random() * 3.6)
    }
    if (contact > 0.48) blink = clock - 0.05
    const shutting = moving * Math.sin(Math.PI * unit((clock - blink) / 0.193)) ** 2

    // Eyes lead the face. While deciding, turn up and to one side. During
    // speech, the small counter-movement of the head follows the jaw.
    const wandering = mood === 'idle' ? moving * 0.59 : 0
    const x = thinking ? lean * (0.57 + moving * 0.28 * Math.sin(3.5 * t)) : state.gazeX + idleX * wandering
    const y = thinking ? 0.77 : state.gazeY + idleY * wandering
    const gx = MathUtils.clamp(lookX.step(dt, (1 - sleep) * x, 21), -1, 1)
    const gy = MathUtils.clamp(lookY.step(dt, (1 - sleep) * y, 21), -1, 1)
    const shake = error * Math.sin(26 * age) * Math.exp(-5 * age)
    const roll = tilt.step(
      dt,
      lean * (focus * 0.085 + (thinking ? 0.14 : 0) + sleep * 0.095) +
        moving * (Math.sin(1.7 * t) * 0.027 + shake * 0.29 + (held ? 0.082 * Math.sin(6 * t) : 0)),
      13,
      0.59,
    )
    const yaw = headX.step(dt, gx, 13),
      pitch = headY.step(dt, gy, 13)
    pose.rotation.set(
      moving * (-0.095 * pitch + (speaking ? 0.095 * (opening - 0.56) : 0) + sleep * 0.087),
      moving * (0.21 * yaw + 0.14 * shake),
      moving * roll,
    )
    ornament.rotation.z = moving * (-tilt.velocity * 0.068 + Math.sin(t * 2.4) * 0.068)

    // Only the leading edge of an impact compresses the toy. The spring then
    // overshoots, preserving approximate volume as it returns to rest.
    stretch.value -= 0.113 * contact
    stretch.velocity -= 1.72 * contact
    const breath = Math.sin((sleep > 0.5 ? 1.68 : 2.8) * t) * (0.016 + 0.016 * sleep)
    const squeeze = stretch.step(
      dt,
      moving * (breath + 0.096 * wonder - 0.112 * sleep + (speaking ? 0.046 * (opening - 0.5) : 0)),
      24,
      0.37,
    )
    const height = 1 + moving * MathUtils.clamp(squeeze, -0.24, 0.22)
    const width = 1 / Math.sqrt(height)
    const excited = size.step(dt, 0.044 * focus + 0.035 * happy + 0.048 * lift, 18, 0.52)
    const scale = 1 + moving * excited
    const hop = mood === 'happy' && age < 0.76 ? 0.136 * Math.sin((Math.PI * age) / 0.38) ** 2 : 0
    pose.scale.set(width * scale, height * scale, width * scale)
    pose.position.y = (height * scale - 1) * (held ? 0.15 : 1) + moving * hop

    const eyeY = eyeLine + 0.058 * gy - 0.035 * sleep
    const eyeX = 0.072 * gx
    const closeUp = Math.max(shutting * (1 - sleep), happy * (1 - sleep))
    const eyeWidth = 1 + 0.105 * wonder + 0.09 * focus
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1,
        eye = i ? right : left
      onFace(eye, eyeX + side * spacing, eyeY)
      eye.rotation.z = side * (-0.28 * error + 0.047 * wonder)
      const squint = side === lean ? 1 - 0.23 * deciding : 1
      eye.scale.set(eyeWidth, squint * openness * (1 + focus * 0.12 + wonder * 0.072 - 0.2 * error), 1)
      eye.morphTargetInfluences![0] = closeUp
      eye.morphTargetInfluences![1] = sleep
    }
    onFace(mouth, eyeX * 0.82, eyeY - 0.183)
    mouth.scale.setScalar((1 + 0.39 * happy) * (1 - 0.46 * sleep))
    mouth.morphTargetInfluences![0] = opening * (1 - error)
    mouth.morphTargetInfluences![1] = error
  }

  update(0, { mood: 'idle', gazeX: 0, gazeY: 0, speed: 0, impact: 0 })

  function dispose() {
    // Both eyes share one mesh buffer and material. Keep disposal local so
    // externally attached nameplates or hit targets are never released here.
    const geometries = new Set<BufferGeometry>(),
      materials = new Set<Material>()
    pose.traverse(item => {
      if (!(item instanceof Mesh)) return
      geometries.add(item.geometry)
      if (Array.isArray(item.material)) item.material.forEach(m => materials.add(m))
      else materials.add(item.material)
    })
    geometries.forEach(geometry => geometry.dispose())
    materials.forEach(material => material.dispose())
    pose.removeFromParent()
  }

  return { root, update, dispose }
}
