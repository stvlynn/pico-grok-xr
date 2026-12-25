import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { World } from './world'

// Multi-touch and XR use the same physical targets. Fit a throw to recent
// samples, not the last event, which can be a stationary pointerup.
export class Motion {
  private samples: { t: number; p: Vector3 }[] = []
  push(t: number, p: Vector3) {
    this.samples.push({ t, p: p.clone() })
    while (this.samples.length > 1 && t - this.samples[0].t > 0.095) this.samples.shift()
  }
  velocity(now: number) {
    const a = this.samples[0],
      b = this.samples.at(-1)
    const v = new Vector3()
    if (!a || !b || b.t - a.t < 0.008 || now - b.t > 0.085) return v
    return v
      .subVectors(b.p, a.p)
      .divideScalar(b.t - a.t)
      .multiplyScalar(Math.max(0, 1 - (now - b.t) * 10))
      .clampLength(0, 3.5)
  }
}
type Drag = {
  id: string
  start: Vector2
  motion: Motion
  delta: Vector3
  dragging: boolean
  height: number
  lift: number
}
export function pointer(world: World) {
  const { desk, canvas } = world
  const hands = new Map<number, Drag>()
  const caster = new Raycaster()
  const plane = new Plane(new Vector3(0, 1, 0), 0)
  const at = (e: MouseEvent) => {
    caster.setFromCamera(
      new Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2),
      world.camera,
    )
    return world.hit(caster.ray, 1.075)
  }
  function surface(h: number) {
    plane.constant = -h
    return caster.ray.intersectPlane(plane, new Vector3())
  }
  function aim(e: PointerEvent) {
    const id = at(e)
    const p = surface(0.08)
    if (p) world.cursor.copy(p)
    world.lastActive = world.time
    world.pointerActive = true
    desk.hover = id
    canvas.style.cursor = id ? 'grab' : 'default'
  }
  canvas.addEventListener('pointerdown', e => {
    if (world.xr || e.button !== 0) return
    const id = at(e)
    if (!id) {
      if (desk.selected) desk.focus('')
      return
    }
    const body = desk.physics.body(id)!
    if (body.held || Array.from(hands.values()).some(h => h.id === id)) return
    const height = body.position.y
    const q = surface(height)
    if (!q) return
    world.interact()
    canvas.setPointerCapture(e.pointerId)
    const motion = new Motion()
    motion.push(e.timeStamp * 0.001, body.position)
    hands.set(e.pointerId, {
      id,
      start: new Vector2(e.clientX, e.clientY),
      motion,
      delta: body.position.clone().sub(q),
      height,
      dragging: false,
      lift: 0,
    })
    canvas.style.cursor = 'grabbing'
  })
  canvas.addEventListener('pointermove', e => {
    if (world.xr) return
    const h = hands.get(e.pointerId)
    if (!h) return aim(e)
    at(e)
    const q = surface(h.height)
    const body = desk.physics.body(h.id)
    if (!q || !body) return
    const distance = Math.hypot(h.start.x - e.clientX, h.start.y - e.clientY)
    if (!h.dragging && distance < 6) return
    if (!h.dragging) {
      h.dragging = true
      desk.physics.grab(h.id, body.position)
    }
    q.add(h.delta)
    q.y += h.lift + (e.shiftKey ? Math.max(0, h.start.y - e.clientY) * 0.0015 : 0.012)
    if (q.z < -0.28) q.y += (-0.28 - q.z) * 0.7
    world.cursor.copy(q)
    h.motion.push(e.timeStamp * 0.001, q)
    desk.physics.move(h.id, q)
    desk.hover = h.id
  })
  function end(e: PointerEvent) {
    const h = hands.get(e.pointerId)
    if (!h) return
    hands.delete(e.pointerId)
    const cancel = e.type !== 'pointerup'
    if (h.dragging) {
      const v = cancel ? new Vector3() : h.motion.velocity(e.timeStamp * 0.001)
      if (v.length() > 0.95) v.y = Math.max(v.y, v.length() * 0.42)
      desk.physics.release(h.id, v)
    } else if (!cancel) desk.focus(h.id)
    canvas.style.cursor = 'default'
    desk.hover = ''
    world.pointerActive = false
    world.interact()
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(type, end)
  canvas.addEventListener('pointerleave', () => {
    if (!hands.size) {
      world.pointerActive = false
      desk.hover = ''
    }
  })
  canvas.addEventListener(
    'wheel',
    e => {
      if (world.xr) return
      const drag = Array.from(hands.values()).find(h => h.dragging)
      const id = at(e)
      const delta = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 20 : 1)
      if (drag) {
        drag.lift = Math.max(0, Math.min(0.37, drag.lift - delta * 0.00082))
        const p = surface(drag.height)
        if (p) {
          p.add(drag.delta)
          p.y += drag.lift
          desk.physics.move(drag.id, p)
        }
      } else if (id) desk.physics.spin(id, Math.sign(delta) * Math.min(23, 5 + Math.abs(delta) * 0.16))
      else return
      e.preventDefault()
      world.interact()
    },
    { passive: false },
  )
  canvas.addEventListener('contextmenu', e => {
    e.preventDefault()
    if (world.xr) return
    const id = at(e)
    if (!id) return
    desk.physics.toss(id, new Vector3(0, 2.1, 0))
    desk.bots.find(b => b.id === id)!.happy = 1.2
    world.interact()
  })
  addEventListener('blur', () => {
    for (const h of hands.values()) desk.physics.release(h.id, new Vector3())
    hands.clear()
    desk.hover = ''
    world.pointerActive = false
  })
}
