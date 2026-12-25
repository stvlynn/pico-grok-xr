import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { TablePhysics, type TableBody } from '../src/physics.ts'

const table = () => new TablePhysics(1.1, 0.66, 0.13)
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
const r = 0.075

function run(world: TablePhysics, seconds: number, fps = 90) {
  for (let i = 0; i < Math.round(seconds * fps); i++) world.step(1 / fps)
}

function settled(b: TableBody, radius = r) {
  assert.equal(b.position.y, radius)
  assert.equal(b.velocity.length(), 0)
  assert.ok(b.quaternion.equals(new Quaternion()))
  assert.equal(b.impact, 0)
  assert.equal(b.held, false)
}

test('gravity, bounce and impact decay lead to a stable resting contact', () => {
  const world = table()
  world.add('a', r, v(0, 0.32))
  const b = world.body('a')!
  world.step(0.1)
  assert.ok(Math.abs(b.position.y - (0.32 - (9.81 * 0.1 ** 2) / 2)) < 0.002)
  assert.ok(Math.abs(b.velocity.y + 0.981) < 0.01)
  let bounces = 0,
    strongest = 0
  for (let i = 0; i < 180; i++) {
    const incoming = b.velocity.y
    world.step(1 / 90)
    if (incoming < 0 && b.velocity.y > 0) bounces++
    strongest = Math.max(strongest, b.impact)
    assert.ok(b.position.y >= r && b.position.y < 0.32)
  }
  assert.ok(bounces >= 2 && strongest > 0.75 && strongest <= 1)
  settled(b)
})

test('a slide transitions to rolling with no slip, then the face rights itself', () => {
  const world = table()
  world.add('a', r, v())
  const a = world.body('a')!
  world.toss('a', v(1))
  run(world, 0.2)
  assert.ok(a.position.x > 0.1 && a.quaternion.z < -0.5)
  const before = a.quaternion.clone(),
    x = a.position.x
  world.step(1 / 60)
  const roll = before.angleTo(a.quaternion)
  assert.ok(Math.abs(roll - (a.position.x - x) / r) < 0.003)
  run(world, 2)
  assert.ok(a.position.x > 0.25 && a.position.x < 0.45)
  settled(a)
})

test('unequal mass collision transfers momentum with energy loss', () => {
  const world = table()
  world.add('light', 0.065, v(-0.18, 0.3))
  world.add('heavy', 0.085, v(0, 0.3))
  world.toss('light', v(1))
  run(world, 0.06)
  const a = world.body('light')!,
    b = world.body('heavy')!
  const ratio = (0.085 / 0.065) ** 3
  assert.ok(a.velocity.x < 0 && b.velocity.x > 0.4)
  assert.ok(Math.abs(a.velocity.x + ratio * b.velocity.x - 1) < 0.01)
  assert.ok(a.velocity.x ** 2 + ratio * b.velocity.x ** 2 < 0.9)
  assert.ok(a.impact > 0 && b.impact > 0)
  assert.ok(a.position.distanceTo(b.position) >= 0.15 - 1e-9)
})

test('a flick wakes a sleeping neighbour and a spin does not drift at rest', () => {
  const world = table()
  world.add('a', r, v(-0.24))
  world.add('b', r, v())
  run(world, 1)
  const b = world.body('b')!
  settled(b)
  world.toss('a', v(1.5))
  run(world, 0.1)
  assert.ok(b.velocity.x > 0.5)
  run(world, 3)
  settled(b)
  const here = b.position.clone()
  world.spin('b', -18)
  run(world, 0.1)
  assert.ok(b.quaternion.y < -0.6)
  run(world, 3)
  assert.ok(b.position.equals(here))
  settled(b)
})

test('two grips are independent, ease toward bounded targets and carry release momentum', () => {
  const world = table()
  world.add('a', r, v(-0.3))
  world.add('b', r, v(0.3))
  const a = world.body('a')!,
    b = world.body('b')!
  world.grab('a', v(-0.3, r))
  const target = v(0.3, 1.8, -0.1)
  world.grab('b', target)
  target.setScalar(0) // tracking vectors can be reused on subsequent frames
  for (let i = 0; i <= 27; i++) {
    world.move('a', v(-0.3 + i / 150, r))
    world.step(1 / 90)
  }
  assert.ok(a.held && b.held)
  assert.ok(a.position.x < -0.12 && a.position.x > -0.17)
  assert.ok(b.position.distanceTo(v(0.3, r + 0.4, -0.1)) < 0.001)
  world.release('a')
  assert.ok(a.velocity.x > 0.5 && a.velocity.x < 0.7)
  assert.ok(!a.held && b.held)
  world.release('b', v(0, 1, 0))
  assert.ok(b.velocity.equals(v(0, 1, 0)))
  world.step(0.05)
  assert.ok(b.position.y > r + 0.4)
  run(world, 3)
  settled(a)
  settled(b)
})

test('the curved corner reflects along its normal, including for extreme aim positions', () => {
  const world = table()
  world.add('a', r, v(0.42, 0.25, 0.2))
  const a = world.body('a')!
  world.toss('a', v(1, 0, 1))
  world.step(0.06)
  assert.ok(a.velocity.x < -0.5 && a.velocity.z < -0.5)
  assert.ok(a.impact > 0.4)
  world.reset('a', v(1000, -1000, 1000))
  const d = Math.hypot(a.position.x - 0.42, a.position.z - 0.2)
  assert.ok(Math.abs(d - (0.13 - r)) < 1e-10)
  settled(a)
})

test('mixed throws and spin give the same transforms at 30, 60, 72, 90 and 120 Hz', () => {
  const simulate = (fps: number, idle = false) => {
    const world = table()
    world.add('a', r, v(-0.25))
    world.add('b', r, v(0.1))
    if (idle) run(world, 1, fps)
    world.toss('a', v(1.65, 1.36, 0.2))
    world.spin('a', 15)
    run(world, 0.5, fps)
    return ['a', 'b'].flatMap(id => {
      const b = world.body(id)!
      return [...b.position.toArray(), ...b.quaternion.toArray(), ...b.velocity.toArray()]
    })
  }
  const reference = simulate(90)
  for (const fps of [30, 60, 72, 90, 120]) {
    assert.deepEqual(simulate(fps), reference)
    assert.deepEqual(simulate(fps, true), reference)
  }
})

test('crowded high-speed play stays inside the rim and all faces recover', () => {
  const world = table()
  const radii = Array.from({ length: 12 }, (_, i) => 0.065 + i * 0.0018)
  for (const [i, radius] of radii.entries()) {
    world.add(String(i), radius, v(((i % 4) - 1.5) * 0.17, 0.1, (Math.floor(i / 4) - 1) * 0.18))
  }
  for (let f = 0; f < 450; f++) {
    const id = String(Math.floor(f / 12) % radii.length)
    if (f % 12 === 0) world.grab(id, v(Math.sin(f), 0.15, Math.cos(f)))
    if (f % 12 === 9) world.release(id, v(Math.sin(f) * 5, 1.4, Math.cos(f) * 5))
    world.step(1 / 90)
    for (const [i, radius] of radii.entries()) {
      const b = world.body(String(i))!
      const { x, y, z } = b.position
      const d = Math.hypot(Math.max(0, Math.abs(x) - 0.42), Math.max(0, Math.abs(z) - 0.2))
      assert.ok(d + radius <= 0.13 + 1e-9 && y >= radius)
      assert.ok(Math.abs(b.quaternion.length() - 1) < 1e-9)
    }
  }
  for (const i of radii.keys()) world.release(String(i))
  run(world, 6)
  for (const [i, radius] of radii.entries()) settled(world.body(String(i))!, radius)
})

test('12 toys separate after calibration onto a 36 × 24 cm physical surface', () => {
  const world = new TablePhysics(0.36, 0.24, 0.018)
  const ids = Array.from({ length: 12 }, (_, i) => String(i))
  const radius = 0.026
  // Several saved positions can project onto the same corner after a resize.
  for (const id of ids) world.add(id, radius, v(0.5, 0, 0.3))
  const checkRest = () => {
    run(world, 5, 72)
    for (const [index, id] of ids.entries()) {
      const a = world.body(id)!
      settled(a, radius)
      for (const other of ids.slice(index + 1)) {
        assert.ok(a.position.distanceTo(world.body(other)!.position) > 2 * radius - 1e-5)
      }
    }
  }
  checkRest()
  for (let frame = 0; frame < 360; frame++) {
    const i = Math.floor(frame / 12)
    const id = ids[i % ids.length]
    if (frame % 12 === 0) world.grab(id, v(Math.sin(i), 0.18, Math.cos(i)))
    if (frame % 12 === 8) world.release(id, v(3 * Math.sin(i), 1.7, 3 * Math.cos(i)))
    world.step(1 / 72)
    for (const key of ids) {
      const { x, y, z } = world.body(key)!.position
      assert.ok(Math.abs(x) + radius <= 0.18 + 1e-9 && Math.abs(z) + radius <= 0.12 + 1e-9)
      assert.ok(y >= radius && y < 0.65)
    }
  }
  checkRest()
})

test('repeated tosses in midair stay within reach without a ceiling bounce', () => {
  const world = table()
  world.add('a', r, v())
  const a = world.body('a')!
  for (let i = 0; i < 90; i++) {
    world.toss('a', v(0, 3))
    world.step(1 / 15)
    assert.ok(a.position.y <= r + 0.6)
    assert.equal(a.impact, 0)
  }
  assert.ok(a.position.y > 0.55)
  run(world, 3)
  settled(a)
})

test('lost tracking, suspended frames, reset and removal do not corrupt the world', () => {
  const world = table()
  world.add('a', r, v())
  const a = world.body('a')!
  world.grab('a', v(NaN))
  world.toss('a', v(Infinity))
  world.spin('a', NaN)
  world.step(NaN)
  settled(a)
  world.toss('a', v(0, 1.5))
  world.step(120)
  assert.ok(a.velocity.y > 0)
  world.reset('a', v())
  settled(a)
  world.remove('a')
  world.release('a')
  assert.equal(world.body('a'), undefined)
  world.add('b', r, v())
  world.dispose()
  assert.equal(world.body('b'), undefined)
})
