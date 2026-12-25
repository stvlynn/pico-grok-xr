import * as T from 'three'
import { fromCorners, fromPlane, corners, type Surface } from './surface'
import type { World } from './world'

export type Phase = 'scan' | 'manual' | 'review' | 'placed'
export function position(p: DOMPointReadOnly) {
  return new T.Vector3(p.x, p.y, p.z)
}
export function rotation(p: DOMPointReadOnly) {
  return new T.Quaternion(p.x, p.y, p.z, p.w)
}
const up = new T.Vector3(0, 1, 0)

// No table mesh, default table height or head-relative fallback. The user
// must explicitly accept a measured area before it can become a collider.
export class Placement {
  phase: Phase = 'scan'
  readonly points: T.Vector3[] = []
  readonly guides = new T.Group()
  readonly marks: T.Mesh[] = []
  readonly lines: T.Mesh[] = []
  surface?: Surface
  error = ''
  private anchor?: XRAnchor
  private lost = 0
  private lastCheck = -1
  private floor?: XRReferenceSpace
  private hits?: XRHitTestSource
  private closed = false
  private ticket = 0
  private manual = false
  private readonly markGeo = new T.SphereGeometry(0.009, 16, 10)
  private readonly lineGeo = new T.BoxGeometry(1, 0.003, 0.004)
  private readonly glow = new T.MeshBasicMaterial({ color: 0x52ecf7, transparent: true, opacity: 0.93 })
  constructor(
    readonly world: World,
    readonly space: XRReferenceSpace,
    readonly session: XRSession,
  ) {
    for (let i = 0; i < 4; i++) {
      const mark = new T.Mesh(this.markGeo, this.glow)
      const line = new T.Mesh(this.lineGeo, this.glow)
      this.guides.add(mark, line)
      this.marks.push(mark)
      this.lines.push(line)
    }
    world.scene.add(this.guides)
    world.deskRoot.visible = false
    this.guides.visible = false
    space.addEventListener('reset', this.reset)
    session
      .requestReferenceSpace('local-floor')
      .then(f => (this.floor = f))
      .catch(() => {})
    void this.hitSource()
  }
  private async hitSource() {
    try {
      const viewer = await this.session.requestReferenceSpace('viewer')
      const source = await this.session.requestHitTestSource?.({ space: viewer })
      if (this.closed) source?.cancel()
      else this.hits = source
    } catch {
      /* Plane-only runtimes can still intersect the gaze ray. */
    }
  }
  private dropAnchor() {
    ++this.ticket
    try {
      this.anchor?.delete()
    } catch {
      /* Session closed. */
    }
    this.anchor = undefined
    this.lost = 0
  }
  reset = () => {
    this.dropAnchor()
    this.world.deskRoot.visible = false
    this.world.desk.focus('')
    this.world.desk.hover = ''
    this.phase = 'scan'
    this.manual = false
    this.surface = undefined
    this.error = ''
    this.points.length = 0
    this.draw([])
  }
  startManual() {
    this.reset()
    this.phase = 'manual'
    this.manual = true
  }
  undo() {
    if (!this.manual) return this.reset()
    this.phase = 'manual'
    this.error = ''
    this.surface = undefined
    this.points.pop()
    this.draw(this.points)
  }
  // The tracked tip is the center of a joint, not the skin. The caller
  // subtracts the reported joint radius before submitting the contact point.
  sample(p: T.Vector3) {
    if (this.phase !== 'manual') return
    if (this.points.some(v => v.distanceTo(p) < 0.12)) {
      this.error = '请移动到下一个边角再捏合。'
      return
    }
    if (this.points.length && Math.abs(this.points[0].y - p.y) > 0.04) {
      this.error = '高度差太大，请把光点贴近同一张桌面。'
      return
    }
    this.error = ''
    this.points.push(p.clone())
    if (this.points.length === 3) {
      try {
        this.review(fromCorners(this.points[0], this.points[1], this.points[2]))
        return
      } catch (e) {
        this.points.pop()
        this.error = e instanceof Error ? e.message : '请重新选点'
      }
    }
    this.draw(this.points)
  }
  private draw(pts: T.Vector3[]) {
    this.guides.visible = pts.length > 0
    this.marks.forEach((mark, i) => {
      const a = pts[i],
        b = pts[(i + 1) % pts.length],
        line = this.lines[i]
      mark.visible = !!a
      line.visible = !!a && !!b && (i < pts.length - 1 || pts.length === 4)
      if (mark.visible) mark.position.copy(a)
      if (line.visible) {
        const delta = b.clone().sub(a)
        line.scale.x = delta.length()
        line.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), delta.normalize())
        line.position.lerpVectors(a, b, 0.5)
      }
    })
  }
  private review(s: Surface) {
    this.surface = s
    this.phase = 'review'
    this.error = ''
    this.draw(corners(s))
  }
  private scan(frame: XRFrame, viewer: XRViewerPose) {
    const eye = position(viewer.transform.position)
    const forward = new T.Vector3(0, 0, -1).applyQuaternion(rotation(viewer.transform.orientation))
    if (forward.y > -0.08) return
    const floorY = this.floor ? frame.getPose(this.floor, this.space)?.transform.position.y : undefined
    let hit: T.Vector3 | undefined
    if (this.hits) {
      try {
        const pose = frame.getHitTestResults(this.hits)[0]?.getPose(this.space)
        if (pose) hit = position(pose.transform.position)
      } catch {
        this.hits = undefined
      }
    }
    let best = Infinity
    let selected: Surface | undefined
    for (const plane of frame.detectedPlanes ?? []) {
      if (
        plane.orientation === 'vertical' ||
        ['floor', 'ceiling', 'wall', 'door', 'window'].includes(plane.semanticLabel ?? '')
      )
        continue
      const pose = frame.getPose(plane.planeSpace, this.space)
      if (!pose || plane.polygon.length < 3) continue
      const matrix = new T.Matrix4().fromArray(pose.transform.matrix)
      const poly = Array.from(plane.polygon, p => position(p).applyMatrix4(matrix))
      const y = poly[0].y
      const t = (y - eye.y) / forward.y
      if (t <= 0.14 || t > 2.2 || t >= best) continue
      if (hit && Math.abs(hit.y - y) > 0.055) continue
      const point = hit ?? eye.clone().addScaledVector(forward, t)
      const surface = fromPlane(poly, point, eye, floorY)
      if (surface) {
        selected = surface
        best = t
      }
    }
    if (selected) this.review(selected)
  }
  confirm(frame: XRFrame) {
    if (this.phase !== 'review' || !this.surface) return
    const { center, orientation, width, depth } = this.surface
    const { desk, deskRoot } = this.world
    desk.fit(width, depth)
    deskRoot.position.copy(center)
    deskRoot.quaternion.copy(orientation)
    deskRoot.updateMatrixWorld()
    deskRoot.visible = true
    this.guides.visible = false
    this.phase = 'placed'
    this.world.interact()
    const ticket = ++this.ticket
    if (frame.createAnchor && typeof XRRigidTransform !== 'undefined') {
      try {
        const pose = new XRRigidTransform({ x: center.x, y: center.y, z: center.z }, orientation)
        frame
          .createAnchor(pose, this.space)
          .then(anchor => {
            if (ticket === this.ticket) this.anchor = anchor
            else anchor.delete()
          })
          .catch(() => {})
      } catch {
        /* The confirmed position remains fixed in the local space. */
      }
    }
  }
  update(frame: XRFrame, viewer: XRViewerPose, dt: number) {
    const { deskRoot, time } = this.world
    if (this.phase === 'scan' && time - this.lastCheck > 0.17) {
      this.lastCheck = time
      try {
        this.scan(frame, viewer)
      } catch {
        this.error = '无法读取平面，请手动标定。'
      }
    }
    if (this.phase !== 'placed') return
    if (!this.anchor) {
      deskRoot.visible = true
      return
    }
    const pose = frame.getPose(this.anchor.anchorSpace, this.space)
    if (!pose) {
      this.lost += dt
      deskRoot.visible = this.lost < 0.25
      if (this.lost > 1.7) {
        this.reset()
        this.error = '定位暂时丢失，请重新确认桌面。'
      }
      return
    }
    this.lost = 0
    const q = rotation(pose.transform.orientation)
    if (up.clone().applyQuaternion(q).y < 0.98) {
      this.reset()
      this.error = '锚点倾斜，请重新确认桌面。'
      return
    }
    deskRoot.visible = true
    deskRoot.position.copy(position(pose.transform.position))
    deskRoot.quaternion.copy(q)
    deskRoot.updateMatrixWorld()
  }
  dispose() {
    this.closed = true
    this.dropAnchor()
    this.space.removeEventListener('reset', this.reset)
    try {
      this.hits?.cancel()
    } catch {
      /* Session closed. */
    }
    this.guides.removeFromParent()
    this.markGeo.dispose()
    this.lineGeo.dispose()
    this.glow.dispose()
  }
}
