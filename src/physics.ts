import { Quaternion, Vector3 } from 'three'

// Metres, seconds, world-space angular velocities. 360 is divisible by the
// common 60/72/90/120 Hz frame rates. Even a fast flick travels < 12 mm/tick.
const H = 1 / 360
const GRAVITY = 9.81
const MAX_APEX = 0.6
const UP = new Vector3(0, 1, 0)
const INERTIA = 2.5 // m*r²/I for a solid sphere
const FRICTION = 1 / (1 + INERTIA)
const AIR_DRAG = Math.exp(-0.12 * H)
const AIR_SPIN = Math.exp(-0.35 * H)
const HAND_SPIN = Math.exp(-13 * H)
const FADE = Math.exp(-10 * H)
const GRIP = 52 // critical spring frequency, rad/s
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi))
const valid = (v: Vector3) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)

/** Live transforms in the local tabletop frame. Copy, don't mutate, for rendering. */
export interface TableBody {
  readonly position: Vector3
  readonly quaternion: Quaternion
  readonly velocity: Vector3
  readonly impact: number
  readonly held: boolean
}

class Ball {
  readonly radius: number
  readonly position = new Vector3()
  readonly quaternion = new Quaternion()
  readonly velocity = new Vector3()
  readonly omega = new Vector3()
  readonly recovery = new Vector3()
  readonly target = new Vector3()
  readonly inverseMass: number
  held = false
  sleeping = false
  separating = false
  impact = 0

  constructor(radius: number) {
    this.radius = radius
    this.inverseMass = (0.075 / radius) ** 3
  }

  // Give the hand authority without making it an immovable obstacle.
  get mobility() {
    return this.inverseMass * (this.held ? 0.18 : 1)
  }

  hit(speed: number) {
    this.impact = Math.max(this.impact, clamp((speed - 0.14) / 2.3, 0, 1))
  }

  // Bound the predicted apex instead of bouncing off an invisible ceiling.
  // Repeated jumps and upward impacts must not launch a toy out of reach.
  limitLaunch() {
    const budget = 2 * GRAVITY * Math.max(0, MAX_APEX + this.radius - this.position.y)
    if (this.velocity.y > 0 && this.velocity.y ** 2 > budget) this.velocity.y = Math.sqrt(budget)
  }
}

/** A small, fixed-step rigid body world with an analytic rounded table rim. */
export class TablePhysics {
  private readonly width: number
  private readonly depth: number
  private readonly corner: number
  private readonly byId = new Map<string, Ball>()
  private balls: Ball[] = []
  private accumulator = 0
  // Shared scratch space keeps the contact and orientation passes allocation-free.
  private readonly normal = new Vector3()
  private readonly scratch = new Vector3()
  private readonly tangent = new Vector3()
  private readonly turn = new Quaternion()
  private readonly tilt = new Quaternion()

  constructor(width: number, depth: number, corner: number) {
    if (!(width > 0 && depth > 0 && corner >= 0 && Number.isFinite(width + depth + corner)))
      throw new RangeError('Invalid table dimensions')
    this.width = width
    this.depth = depth
    this.corner = Math.min(corner, width / 2, depth / 2)
  }

  body(id: string): TableBody | undefined {
    return this.byId.get(id)
  }

  add(id: string, radius: number, position: Vector3) {
    if (!(radius > 0 && radius * 2 < Math.min(this.width, this.depth)))
      throw new RangeError('Bot must fit on the table')
    this.byId.set(id, new Ball(radius))
    this.balls = Array.from(this.byId.values())
    this.reset(id, position)
  }

  remove(id: string) {
    if (this.byId.delete(id)) this.balls = Array.from(this.byId.values())
  }

  reset(id: string, position: Vector3) {
    const b = this.byId.get(id)
    if (!b) return
    b.held = b.sleeping = false
    b.impact = 0
    b.velocity.setScalar(0)
    b.omega.setScalar(0)
    b.recovery.setScalar(0)
    b.quaternion.identity()
    this.setTarget(b, valid(position) ? position : b.position)
    b.position.copy(b.target)
  }

  grab(id: string, centerTarget: Vector3) {
    const b = this.byId.get(id)
    if (!b || !valid(centerTarget)) return
    b.held = true
    b.sleeping = false
    this.setTarget(b, centerTarget)
  }

  move(id: string, centerTarget: Vector3) {
    const b = this.byId.get(id)
    if (b?.held && valid(centerTarget)) this.setTarget(b, centerTarget)
  }

  private setTarget(b: Ball, center: Vector3) {
    b.target.copy(center)
    b.target.y = clamp(center.y, b.radius, b.radius + 0.4)
    this.projectRim(b.target, b.radius)
  }

  release(id: string, throwVelocity?: Vector3) {
    const b = this.byId.get(id)
    if (!b?.held) return
    this.toss(id, throwVelocity && valid(throwVelocity) ? throwVelocity : b.velocity)
  }

  /** Set launch velocity, releasing any grip. A cap also bounds tracking spikes. */
  toss(id: string, velocity: Vector3) {
    const b = this.byId.get(id)
    if (!b || !valid(velocity)) return
    b.held = b.sleeping = false
    b.velocity.copy(velocity).clampLength(0, 3.8)
    b.velocity.y = Math.min(b.velocity.y, 3)
    b.limitLaunch()
  }

  spin(id: string, speed: number) {
    const b = this.byId.get(id)
    if (!b || !Number.isFinite(speed)) return
    b.sleeping = false
    b.omega.y = clamp(speed, -35, 35)
  }

  dispose() {
    this.byId.clear()
    this.balls.length = 0
    this.accumulator = 0
  }

  step(dt: number) {
    if (!(dt > 0 && Number.isFinite(dt))) return
    this.accumulator += Math.min(dt, 0.1) // don't simulate a suspended tab
    const ticks = Math.floor((this.accumulator + 1e-12) / H)
    this.accumulator = Math.max(0, this.accumulator - ticks * H)
    for (let tick = 0; tick < ticks; tick++) {
      let awake = false
      for (const b of this.balls) {
        if (b.sleeping) continue
        awake = true
        this.integrate(b)
      }
      if (!awake) break
      // Re-project after contact impulses, e.g. a pinch against a group at the rim.
      for (let pass = 0; pass < 4; pass++) {
        let contact = false
        for (let i = 0; i < this.balls.length; i++) {
          const a = this.balls[i]
          for (let j = i + 1; j < this.balls.length; j++) {
            if (this.collide(a, this.balls[j], j)) contact = true
          }
        }
        for (const b of this.balls) if (!b.sleeping) this.tableContacts(b)
        if (!contact) break
      }
      for (const b of this.balls) if (!b.sleeping) this.rotate(b)
    }
  }

  private integrate(b: Ball) {
    b.separating = false
    b.impact *= FADE
    b.omega.multiplyScalar(AIR_SPIN)
    if (b.held) {
      // Implicit spring: follows at a natural lag and preserves release momentum.
      const delta = this.scratch.subVectors(b.target, b.position)
      b.velocity
        .addScaledVector(delta, H * GRIP * GRIP)
        .multiplyScalar(1 / (1 + H * GRIP) ** 2)
        .clampLength(0, 3.8)
      b.omega.x *= HAND_SPIN
      b.omega.z *= HAND_SPIN
    } else {
      b.velocity.y -= GRAVITY * H
      b.velocity.multiplyScalar(AIR_DRAG)
    }
    b.position.addScaledVector(b.velocity, H)
  }

  // The center's legal area is the table inset by the bot radius. The core is
  // an axis-aligned rectangle, the remainder a radius around its closest point.
  private projectRim(p: Vector3, r: number) {
    const inset = Math.max(r, this.corner)
    const x = this.width / 2 - inset,
      z = this.depth / 2 - inset
    const cx = clamp(p.x, -x, x),
      cz = clamp(p.z, -z, z)
    const dx = cx - p.x,
      dz = cz - p.z
    const arc = inset - r
    const d2 = dx * dx + dz * dz
    if (d2 <= arc * arc) return false
    const d = Math.hypot(dx, dz)
    this.normal.set(dx / d, 0, dz / d)
    p.x = cx - this.normal.x * arc
    p.z = cz - this.normal.z * arc
    return true
  }

  private tableContacts(b: Ball) {
    if (this.projectRim(b.position, b.radius)) this.bounce(b, this.normal, 0.61, 0.22)
    if (b.position.y <= b.radius) {
      b.position.y = b.radius
      this.bounce(b, UP, 0.44, 0.48)
    }
  }

  /** Normal impulse and Coulomb friction at the point touching a fixed surface. */
  private bounce(b: Ball, n: Vector3, restitution: number, friction: number) {
    const closing = -b.velocity.dot(n)
    if (closing <= 0) return
    b.hit(closing)
    const change = closing * (1 + (!b.held && closing > 0.19 ? restitution : 0))
    b.velocity.addScaledVector(n, change)
    if (b.held) return
    // Sliding impulse turns translation into rotation. Once slip is zero this
    // naturally becomes non-slipping rolling, including after angled impacts.
    const slip = this.tangent.crossVectors(n, b.omega).multiplyScalar(b.radius).add(b.velocity)
    slip
      .addScaledVector(n, -slip.dot(n))
      .multiplyScalar(-FRICTION)
      .clampLength(0, friction * change)
    b.velocity.add(slip)
    b.omega.addScaledVector(this.scratch.crossVectors(n, slip), -INERTIA / b.radius)
  }

  private collide(a: Ball, b: Ball, index: number) {
    if (a.sleeping && b.sleeping) return false
    const sum = a.radius + b.radius
    const d2 = a.position.distanceToSquared(b.position)
    if (d2 >= sum * sum - 1e-12) return false
    a.sleeping = b.sleeping = false
    const d = Math.sqrt(d2)
    const n = this.normal.subVectors(b.position, a.position)
    if (sum - d > 1e-6) a.separating = b.separating = true
    // A resize can collapse saved positions onto the same point or edge.
    // Break that symmetry deterministically, including perfect vertical stacks.
    if (d > 1e-9) n.multiplyScalar(1 / d)
    if (d < 1e-9 || Math.abs(n.y) > 0.999999 || d < 0.85 * sum) {
      const angle = index * 2.399963 // golden angle
      const spread = d < 1e-9 ? 1 : 0.02
      n.x += Math.cos(angle) * spread
      n.z += Math.sin(angle) * spread
      n.normalize()
    }
    const ma = a.mobility,
      mb = b.mobility
    const correction = (sum - d) / (ma + mb)
    a.position.addScaledVector(n, -ma * correction)
    b.position.addScaledVector(n, mb * correction)
    const rel = this.tangent.subVectors(b.velocity, a.velocity)
    const closing = -rel.dot(n)
    if (closing <= 0) return true
    a.hit(closing)
    b.hit(closing)
    const impulse = (closing * (closing > 0.18 ? 1.61 : 1)) / (ma + mb)
    a.velocity.addScaledVector(n, -impulse * ma)
    b.velocity.addScaledVector(n, impulse * mb)
    rel
      .addScaledVector(n, closing)
      .addScaledVector(this.scratch.crossVectors(n, a.omega), a.radius)
      .addScaledVector(this.scratch.crossVectors(n, b.omega), b.radius)
      .multiplyScalar(-FRICTION / (ma + mb))
      .clampLength(0, 0.31 * impulse)
    a.velocity.addScaledVector(rel, -ma)
    b.velocity.addScaledVector(rel, mb)
    const torque = this.scratch.crossVectors(n, rel)
    a.omega.addScaledVector(torque, (-INERTIA * ma) / a.radius)
    b.omega.addScaledVector(torque, (-INERTIA * mb) / b.radius)
    return true
  }

  private rotate(b: Ball) {
    const q = b.quaternion,
      w = b.omega,
      v = b.velocity
    if (!b.held) b.limitLaunch()
    const onTable = b.position.y <= b.radius && v.y <= 0
    if (onTable && !b.held) {
      const speed = Math.max(Math.hypot(v.x, v.z), b.radius * Math.hypot(w.x, w.z))
      // Viscoelastic loss plus dry rolling resistance brings it fully to rest.
      const loss = Math.max(0, 1 - H * (0.65 + 0.41 / Math.max(speed, 1e-5)))
      v.x *= loss
      v.z *= loss
      w.x *= loss
      w.z *= loss
    }
    if (onTable || b.held) w.y = Math.sign(w.y) * Math.max(0, Math.abs(w.y) * (1 - 1.3 * H) - 1.6 * H)

    // An independently balanced inner shell rights the face without magically
    // accelerating the center. Let the toy tumble freely during fast rolls.
    const balance =
      (b.held ? 1 : onTable ? clamp(1.4 - v.length() * 5, 0, 1) : 0) * clamp(1.25 - Math.abs(w.y) * 0.4, 0, 1)
    if (balance > 0) {
      const error = this.turn.copy(q).conjugate()
      if (b.held) {
        // Lag slightly behind the moving grip, then spring back.
        const tilt = this.scratch.set(-v.z, 0, v.x).multiplyScalar(0.095).clampLength(0, 0.21)
        error.premultiply(this.tilt.set(tilt.x, 0, tilt.z, 1).normalize())
      }
      const axis = this.scratch.set(error.x, error.y, error.z)
      const sine = axis.length()
      if (sine > 1e-8) {
        const angle = 2 * Math.atan2(sine, Math.abs(error.w)) * (error.w < 0 ? -1 : 1)
        b.recovery.addScaledVector(axis, (balance * 185 * H * angle) / sine)
      }
    }
    b.recovery.multiplyScalar(1 / (1 + 20 * H)).clampLength(0, 10)
    const angular = this.scratch.addVectors(w, b.recovery)
    const speed = angular.length()
    if (speed > 1e-8) {
      this.turn.setFromAxisAngle(angular.multiplyScalar(1 / speed), speed * H)
      q.premultiply(this.turn).normalize()
    }
    if (
      !b.held &&
      !b.separating &&
      onTable &&
      b.impact < 0.001 &&
      v.lengthSq() < 1e-6 &&
      w.lengthSq() < 0.0004 &&
      b.recovery.lengthSq() < 0.0004 &&
      Math.abs(q.w) > 0.9999998
    ) {
      b.sleeping = true
      b.impact = 0
      v.setScalar(0)
      w.setScalar(0)
      b.recovery.setScalar(0)
      q.identity()
    }
  }
}
