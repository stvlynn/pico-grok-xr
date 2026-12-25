import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { corners, fromCorners, fromPlane, type Surface } from '../src/surface.ts'

const p = (x: number, z: number, y = -0.48) => new Vector3(x, y, z)
const up = new Vector3(0, 1, 0)
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + ' ≠ ' + b)
function desk(width = 1.2, depth = 0.72, yaw = 0): Surface {
  return { center: p(0.24, -0.66), orientation: new Quaternion().setFromAxisAngle(up, yaw), width, depth }
}
function world(s: Surface, x: number, z: number, height = 0) {
  return p(x, z, height).applyQuaternion(s.orientation).add(s.center)
}

test('three markers establish right, up and front in physical metres, at any yaw', () => {
  for (const yaw of [0, Math.PI / 2, Math.PI, -0.48, 2.11]) {
    const s = desk(1.06, 0.64, yaw)
    const fl = world(s, -0.53, 0.32),
      fr = world(s, 0.53, 0.32)
    for (const back of [-0.53, -0.1, 0.53]) {
      const result = fromCorners(fl, fr, world(s, back, -0.32))
      near(result.width, s.width)
      near(result.depth, s.depth)
      near(result.center.distanceTo(s.center), 0)
      near(result.orientation.angleTo(s.orientation), 0)
      const expected = [fl, fr, world(s, 0.53, -0.32), world(s, -0.53, -0.32)]
      corners(result).forEach((pt, i) => near(pt.distanceTo(expected[i]), 0))
    }
  }
})

test('manual calibration tolerates jitter, clips oversized desks and explains bad markers', () => {
  const s = fromCorners(p(-1, 0), p(1, 0, -0.47), p(0.51, -1.5, -0.49))
  near(s.width, 1.6)
  near(s.depth, 1.05)
  near(s.center.y, -0.48)
  near(corners(s)[0].z, 0)
  assert.doesNotThrow(() => fromCorners(p(0, 0), p(0.36, 0), p(0.12, -0.24)))
  assert.throws(() => fromCorners(p(0, 0), p(0, 0), p(0, -0.5)), /36 厘米/)
  assert.throws(() => fromCorners(p(0, 0), p(1, 0), p(0.5, -0.1)), /24 厘米/)
  assert.throws(() => fromCorners(p(1, 0), p(0, 0), p(0.5, -0.5)), /左角/)
  assert.throws(() => fromCorners(p(0, 0), p(1, 0), p(1.2, -0.5)), /两角之间/)
  assert.throws(() => fromCorners(p(0, 0), p(1, 0), p(0.5, -0.5, 0.8)), /高度/)
  assert.throws(() => fromCorners(p(0, 0), p(NaN, 0), p(0.5, -0.5)), /定位/)
})

test('plane fit handles either winding, a closing sample, mild noise and a local origin', () => {
  const s = desk(1.2, 0.72, -0.82)
  const poly = corners(s)
  poly[0].y += 0.009
  poly[2].y -= 0.009
  poly.push(poly[0].clone().setY(s.center.y))
  const hit = world(s, -0.22, -0.1),
    eye = world(s, 0.08, 0.73, 0.48)
  for (const outline of [poly, poly.slice().reverse()]) {
    const before = outline.map(v => v.clone())
    const fitted = fromPlane(outline, hit, eye, -1.22)
    assert.ok(fitted)
    near(fitted.width, 1.17)
    near(fitted.depth, 0.69)
    near(fitted.center.distanceTo(s.center), 0)
    near(fitted.orientation.angleTo(s.orientation), 0)
    assert.deepEqual(outline, before)
  }
  const otherSide = fromPlane(poly, hit, world(s, 0, -0.74, 0.48))
  assert.ok(otherSide)
  near(otherSide.orientation.angleTo(s.orientation), Math.PI)
  const shortSide = fromPlane(poly, hit, world(s, 0.97, 0, 0.48))
  assert.ok(shortSide)
  near(shortSide.orientation.angleTo(s.orientation), Math.PI / 2)
})

test('a notch narrower than the scan spacing cannot be bridged, even when all outer corners fit', () => {
  const s = desk(1.6, 0.8, 1.34)
  const poly = [
    [-0.8, 0.4],
    [0.8, 0.4],
    [0.8, -0.4],
    [0.072, -0.4],
    [0.072, 0.19],
    [0.06, 0.19],
    [0.06, -0.4],
    [-0.8, -0.4],
  ].map(([x, z]) => world(s, x, z))
  const eye = world(s, 0, 0.94, 0.45)
  const fit = fromPlane(poly, world(s, -0.24, 0.08), eye)
  assert.ok(fit && fit.width * fit.depth > 0.55)
  const boundary = corners(fit).map(c => c.sub(s.center).applyQuaternion(s.orientation.clone().invert()))
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k <= 160; k++) {
      const pt = boundary[i].clone().lerp(boundary[(i + 1) % 4], k / 160)
      assert.ok(Math.abs(pt.z) < 0.4 && pt.x > -0.8 && pt.x < 0.06)
    }
  }
  assert.equal(fromPlane(poly, world(s, 0.066, -0.28), eye), undefined)
})

test('a rounded outline stays inside the measured edge and a large plane is capped around the hit', () => {
  const s = desk(3.4, 2.2, 0.28)
  const ring = Array.from({ length: 48 }, (_, i) => {
    const a = (Math.PI * i) / 24
    return world(s, 0.66 * Math.cos(a), 0.48 * Math.sin(a))
  })
  const eye = world(s, 0, 0.86, 0.72)
  const round = fromPlane(ring, world(s, 0, 0), eye)
  assert.ok(round && round.width * round.depth > 0.52)
  for (const pt of corners(round)) {
    pt.sub(s.center).applyQuaternion(s.orientation.clone().invert())
    assert.ok((pt.x / 0.66) ** 2 + (pt.z / 0.48) ** 2 < 1)
  }
  const hit = world(s, 0.36, 0.26)
  const large = fromPlane(corners(s), hit, world(s, 0.36, 1.6, 0.72))
  assert.ok(large)
  near(large.width, 1.6)
  near(large.depth, 1.05)
  near(large.center.distanceTo(hit), 0)
})

test('floor, wall, invalid contours and hits off the measured surface are rejected', () => {
  const s = desk()
  const poly = corners(s),
    hit = s.center,
    eye = p(0.24, 0, 0)
  assert.equal(fromPlane(poly, hit, eye, -0.5), undefined)
  assert.equal(fromPlane(poly, hit, eye.clone().setY(0.9)), undefined)
  assert.equal(fromPlane(poly, hit, eye.clone().setY(-0.4)), undefined)
  assert.equal(fromPlane(poly, hit.clone().setY(-0.62), eye), undefined)
  assert.equal(fromPlane(poly, p(1.6, 0.12), eye), undefined)
  assert.equal(fromPlane(poly, p(NaN, 0), eye), undefined)
  assert.equal(fromPlane(corners(desk(0.32, 0.31)), hit, eye), undefined)
  assert.equal(fromPlane([], hit, eye), undefined)
  assert.equal(fromPlane([poly[0], poly[2], poly[1], poly[3]], hit, eye), undefined)
  const wall = poly.map((q, i) => p(q.x, -0.66, i < 2 ? -0.1 : -0.9))
  assert.equal(fromPlane(wall, hit, eye), undefined)
  poly[1].y += 0.06
  assert.equal(fromPlane(poly, hit, eye), undefined)
})
