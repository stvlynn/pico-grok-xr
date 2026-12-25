import { MathUtils, Quaternion, Vector3 } from 'three'

/** A level, metre-scale patch in the same XR reference space as the samples. */
export type Surface = { center: Vector3; orientation: Quaternion; width: number; depth: number }

const UP = new Vector3(0, 1, 0)
const MIN_W = 0.36,
  MIN_D = 0.24,
  MAX_W = 1.6,
  MAX_D = 1.05
const INSET = 0.015,
  EPS = 1e-7
const finite = (p: Vector3) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)
const orientation = (right: Vector3) => new Quaternion().setFromAxisAngle(UP, Math.atan2(-right.z, right.x))

export function corners(s: Surface): Vector3[] {
  const x = s.width / 2,
    z = s.depth / 2
  return [new Vector3(-x, 0, z), new Vector3(x, 0, z), new Vector3(x, 0, -z), new Vector3(-x, 0, -z)].map(p =>
    p.applyQuaternion(s.orientation).add(s.center),
  )
}

/** The third marker can be anywhere along the opposite edge, including a corner. */
export function fromCorners(frontLeft: Vector3, frontRight: Vector3, back: Vector3): Surface {
  if (![frontLeft, frontRight, back].every(finite)) throw Error('定位丢失，请重新标记桌边')
  const heights = [frontLeft.y, frontRight.y, back.y]
  if (Math.max(...heights) - Math.min(...heights) > 0.04) throw Error('三个点高度差太大，请贴着同一张桌面标记')
  const right = frontRight.clone().sub(frontLeft).setY(0)
  const span = right.length()
  if (span < MIN_W - EPS) throw Error('左右两点至少要相隔 36 厘米')
  right.normalize()
  const front = new Vector3(-right.z, 0, right.x)
  const offset = back.clone().sub(frontLeft)
  const across = offset.dot(right),
    reach = -offset.dot(front)
  if (reach < -EPS) throw Error('请先标近侧左角，再标右角，最后标远侧桌边')
  if (reach < MIN_D - EPS) throw Error('请把第三点放在至少 24 厘米外的远侧桌边')
  if (across < -0.04 || across > span + 0.04) throw Error('第三点应在左右两角之间的远侧桌边')
  if (span > 4 || reach > 3) throw Error('范围过大，请在桌面上重新标记一块较小的区域')
  const depth = Math.min(reach, MAX_D)
  const center = frontLeft
    .clone()
    .lerp(frontRight, 0.5)
    .addScaledVector(front, -depth / 2)
  center.y = (frontLeft.y + frontRight.y + back.y) / 3
  return { center, orientation: orientation(right), width: Math.min(span, MAX_W), depth }
}

type Point = { x: number; z: number }
type Span = { left: number; right: number }
const sameFootprint = (a: Point, b: Point) => Math.abs(a.x - b.x) < EPS && Math.abs(a.z - b.z) < EPS

function side(a: Point, b: Point, p: Point) {
  return (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)
}

function intersects(a: Point, b: Point, c: Point, d: Point) {
  if (
    Math.min(a.x, b.x) > Math.max(c.x, d.x) ||
    Math.min(c.x, d.x) > Math.max(a.x, b.x) ||
    Math.min(a.z, b.z) > Math.max(c.z, d.z) ||
    Math.min(c.z, d.z) > Math.max(a.z, b.z)
  )
    return false
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0
}

function contains(poly: Point[], p: Point) {
  let inside = false
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length]
    if (a.z > p.z !== b.z > p.z && p.x < a.x + ((p.z - a.z) * (b.x - a.x)) / (b.z - a.z)) inside = !inside
  }
  return inside
}

function enclosed(poly: Point[], rect: Point[]) {
  // Corner-only checks miss concave outlines with a narrow notch.
  return rect.every(
    (p, i) =>
      contains(poly, p) && poly.every((q, j) => !intersects(p, rect[(i + 1) % 4], q, poly[(j + 1) % poly.length])),
  )
}

// Between two successive vertex heights, every boundary is a straight line.
// Retain only the x-intervals inside the outline across the *whole* strip.
function strip(poly: Point[], low: number, high: number) {
  const mid = (low + high) / 2
  const edges: { lo: number; hi: number }[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length]
    if (a.z > mid === b.z > mid) continue
    const slope = (b.x - a.x) / (b.z - a.z)
    edges.push({ lo: a.x + slope * (low - a.z), hi: a.x + slope * (high - a.z) })
  }
  edges.sort((a, b) => a.lo + a.hi - (b.lo + b.hi))
  const spans: Span[] = []
  for (let i = 0; i + 1 < edges.length; i += 2) {
    const left = Math.max(edges[i].lo, edges[i].hi)
    const right = Math.min(edges[i + 1].lo, edges[i + 1].hi)
    if (right - left >= MIN_W + 2 * INSET - EPS) spans.push({ left, right })
  }
  return spans
}

function overlap(a: Span[], b: Span[]) {
  const spans: Span[] = []
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const left = Math.max(a[i].left, b[j].left),
      right = Math.min(a[i].right, b[j].right)
    if (right - left >= MIN_W + 2 * INSET - EPS) spans.push({ left, right })
    if (a[i].right < b[j].right) i++
    else j++
  }
  return spans
}

// Vertices give exact breaks for steps and recesses. Extra samples help fit
// slanted and curved edges. They never replace a vertex or expand the contour.
function fit(poly: Point[]) {
  const levels = poly.map(p => p.z)
  const min = Math.min(...levels),
    max = Math.max(...levels)
  for (let i = 1; i < 24; i++) levels.push(MathUtils.lerp(min, max, i / 24))
  const z = levels.sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > EPS)
  const strips = z.slice(1).map((end, i) => strip(poly, z[i], end))
  let best: { x: number; z: number; width: number; depth: number; score: number } | undefined
  for (let i = 0; i < strips.length; i++) {
    let active = strips[i]
    for (let j = i; j < strips.length && active.length; j++) {
      if (j > i) active = overlap(active, strips[j])
      const depth = Math.min(MAX_D, z[j + 1] - z[i] - 2 * INSET)
      if (depth < MIN_D - EPS) continue
      for (const { left, right } of active) {
        const width = Math.min(MAX_W, right - left - 2 * INSET)
        // Origin is the hit, so oversized surfaces are cropped around the aim.
        const x = MathUtils.clamp(0, left + INSET + width / 2, right - INSET - width / 2)
        const centerZ = MathUtils.clamp(0, z[i] + INSET + depth / 2, z[j + 1] - INSET - depth / 2)
        const away = Math.hypot(Math.max(0, Math.abs(x) - width / 2), Math.max(0, Math.abs(centerZ) - depth / 2))
        // Prefer the nearest centre when many capped patches contain the hit.
        const score = (width * depth) / (1 + away * 2 + 0.01 * Math.hypot(x, centerZ))
        if (!best || score > best.score) best = { x, z: centerZ, width, depth, score }
      }
    }
  }
  return best
}

/** Fit a conservative rectangle to a detected XR plane in local space.
 * A measured floor height is optional, since 'local' has no absolute altitude. */
export function fromPlane(
  polygon: readonly Vector3[],
  hit: Vector3,
  eye: Vector3,
  floorY?: number,
): Surface | undefined {
  if (!finite(hit) || !finite(eye) || !polygon.every(finite)) return
  const elevation = eye.y - hit.y
  if (elevation < 0.135 || elevation > 1.15) return
  const poly = polygon.filter((p, i) => !i || !sameFootprint(p, polygon[i - 1]))
  if (poly.length > 1 && sameFootprint(poly[0], poly[poly.length - 1])) poly.pop()
  // Bound the quadratic work during live targeting. Never decimate a complex
  // boundary, since a removed vertex may represent a physical gap.
  if (poly.length < 3 || poly.length > 256 || !contains(poly, hit)) return
  const y = polygon.reduce((sum, p) => sum + p.y, 0) / polygon.length
  let low = y,
    high = y
  for (const p of polygon) {
    low = Math.min(low, p.y)
    high = Math.max(high, p.y)
  }
  if (high - low > 0.035 || Math.abs(hit.y - y) > 0.03) return
  if (floorY !== undefined && (!Number.isFinite(floorY) || y - floorY < 0.26 || y - floorY > 1.4)) return
  const longest = new Vector3()
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length]
    const edge = b.clone().sub(a).setY(0)
    if (edge.lengthSq() > longest.lengthSq()) longest.copy(edge)
    for (let j = i + 2; j < poly.length; j++) {
      if (!i && j === poly.length - 1) continue
      if (intersects(a, b, poly[j], poly[(j + 1) % poly.length])) return
    }
  }
  longest.normalize()
  const view = eye.clone().sub(hit).setY(0)
  if (view.lengthSq() < 0.0025) view.set(0, 0, 1)
  view.normalize()
  const axes = [longest, new Vector3(-longest.z, 0, longest.x), new Vector3(view.z, 0, -view.x)]
  let result: Surface | undefined,
    score = 0
  for (const right of axes) {
    const front = new Vector3(-right.z, 0, right.x)
    const local = poly.map(p => ({
      x: (p.x - hit.x) * right.x + (p.z - hit.z) * right.z,
      z: (p.x - hit.x) * front.x + (p.z - hit.z) * front.z,
    }))
    const rect = fit(local)
    if (!rect) continue
    const center = hit.clone().setY(y).addScaledVector(right, rect.x).addScaledVector(front, rect.z)
    // An off-centre hit should not turn the whole desk sideways.
    const toEye = eye.clone().sub(center).setY(0)
    const facing = (toEye.lengthSq() < 0.0025 ? view : toEye.normalize()).dot(front)
    const rank = rect.score * (0.45 + 0.55 * Math.abs(facing))
    if (rank <= score) continue
    if (facing < 0) right.negate()
    const candidate = { center, orientation: orientation(right), width: rect.width, depth: rect.depth }
    if (finite(center) && enclosed(poly, corners(candidate))) {
      result = candidate
      score = rank
    }
  }
  return result
}
