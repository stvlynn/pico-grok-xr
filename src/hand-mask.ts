import {
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three'

const fingers: XRHandJoint[][] = [
  ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
  [
    'index-finger-metacarpal',
    'index-finger-phalanx-proximal',
    'index-finger-phalanx-intermediate',
    'index-finger-phalanx-distal',
    'index-finger-tip',
  ],
  [
    'middle-finger-metacarpal',
    'middle-finger-phalanx-proximal',
    'middle-finger-phalanx-intermediate',
    'middle-finger-phalanx-distal',
    'middle-finger-tip',
  ],
  [
    'ring-finger-metacarpal',
    'ring-finger-phalanx-proximal',
    'ring-finger-phalanx-intermediate',
    'ring-finger-phalanx-distal',
    'ring-finger-tip',
  ],
  [
    'pinky-finger-metacarpal',
    'pinky-finger-phalanx-proximal',
    'pinky-finger-phalanx-intermediate',
    'pinky-finger-phalanx-distal',
    'pinky-finger-tip',
  ],
]
const names: XRHandJoint[] = ['wrist', ...fingers.flat()]
const links: [number, number, number][] = []
for (const [i, finger] of fingers.entries()) {
  let previous = 0 // wrist
  for (const [j, name] of finger.entries()) {
    const current = names.indexOf(name)
    links.push([previous, current, j < 2 ? 0.105 : 0.065])
    // Bridge the palm only, never the gap between thumb and index finger.
    if (i > 1 && j < 2) links.push([names.indexOf(fingers[i - 1][j]), current, 0.046])
    previous = current
  }
}
const UP = new Vector3(0, 1, 0)

/** Depth prepass in XR reference space. The passthrough colour stays untouched. */
export class HandMask {
  readonly root = new InstancedMesh(
    new SphereGeometry(1, 8, 6),
    new MeshBasicMaterial({ colorWrite: false, depthTest: true, depthWrite: true, transparent: false }),
    names.length + links.length,
  )
  private readonly joints = names.map(name => ({ name, center: new Vector3(), radius: 0 }))
  private readonly direction = new Vector3()
  private readonly center = new Vector3()
  private readonly scale = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly matrix = new Matrix4()
  private disposed = false

  constructor() {
    this.root.count = 0
    this.root.visible = false
    this.root.renderOrder = -1000
    this.root.instanceMatrix.setUsage(DynamicDrawUsage)
    this.root.frustumCulled = false // Instances move independently every frame.
    this.root.raycast = () => {}
  }

  update(frame: XRFrame, space: XRReferenceSpace, hand: XRHand): void {
    const batch = this.root
    batch.count = 0
    batch.visible = false
    if (this.disposed || !frame.getJointPose) return
    for (const joint of this.joints) {
      joint.radius = 0
      const source = hand.get(joint.name)
      if (!source) continue
      let pose: XRJointPose | undefined
      try {
        pose = frame.getJointPose(source, space)
      } catch {
        // A source can disappear while switching between controllers and hands.
        continue
      }
      const p = pose?.transform?.position,
        r = pose?.radius
      if (
        !p ||
        pose?.emulatedPosition ||
        !r ||
        r <= 0 ||
        r > 0.04 ||
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        !Number.isFinite(p.z)
      )
        continue
      joint.center.set(p.x, p.y, p.z)
      joint.radius = 0.88 * r // Inset the silhouette to tolerate small tracking errors.
      this.matrix.makeScale(joint.radius, joint.radius, joint.radius).setPosition(joint.center)
      batch.setMatrixAt(batch.count++, this.matrix)
    }
    for (const [i, j, maxLength] of links) {
      const a = this.joints[i],
        b = this.joints[j]
      const r = Math.min(a.radius, b.radius)
      if (!r) continue
      const length = this.direction.subVectors(b.center, a.center).length()
      if (length < 0.001 || length > maxLength) continue
      this.rotation.setFromUnitVectors(UP, this.direction.multiplyScalar(1 / length))
      this.center.lerpVectors(a.center, b.center, 0.5)
      // Inscribe each link in the capsule of the smaller measured radius.
      this.scale.set(r, length * 0.5 + r, r)
      batch.setMatrixAt(batch.count++, this.matrix.compose(this.center, this.rotation, this.scale))
    }
    batch.visible = batch.count > 0
    if (batch.visible) batch.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.root.visible = false
    this.root.removeFromParent()
    this.root.dispose()
    this.root.geometry.dispose()
    this.root.material.dispose()
  }
}
