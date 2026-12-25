import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Group, Line3, Matrix4, Vector3 } from 'three'
import { HandMask } from '../src/hand-mask.ts'

const space = {} as XRReferenceSpace
const tip = 'index-finger-tip',
  distal = 'index-finger-phalanx-distal'
function pose(position: Vector3, radius?: number, emulatedPosition = false): XRJointPose {
  return { transform: { position }, radius, emulatedPosition } as unknown as XRJointPose
}

function render(mask: HandMask, entries: Partial<Record<XRHandJoint, XRJointPose | Error>>) {
  const source = new Map(Object.keys(entries).map(name => [name, { jointName: name }])) as unknown as XRHand
  const frame = {
    getJointPose(joint: XRJointSpace, reference: XRSpace) {
      if (reference !== space) throw Error('wrong space')
      const value = entries[joint.jointName]
      if (value instanceof Error) throw value
      return value
    },
  } as XRFrame
  mask.update(frame, space, source)
}

test('one opaque depth-only batch fits both tracked joints and the smaller bone radius', () => {
  const mask = new HandMask(),
    batch = mask.root
  assert.equal(batch.isInstancedMesh, true)
  assert.equal(batch.visible, false)
  assert.ok(batch.renderOrder < 0)
  assert.equal(batch.material.colorWrite, false)
  assert.equal(batch.material.transparent, false)
  assert.equal(batch.material.depthTest, true)
  assert.equal(batch.material.depthWrite, true)
  const a = new Vector3(0.1, -0.22, -0.34),
    b = new Vector3(0.109, -0.203, -0.354)
  render(mask, { [distal]: pose(a, 0.01), [tip]: pose(b, 0.0065) })
  assert.ok(batch.visible)
  assert.equal(batch.count, 3)
  const joint = new Line3(a, b),
    transform = new Matrix4(),
    vertex = new Vector3()
  const positions = batch.geometry.getAttribute('position')
  for (let i = 0; i < batch.count; i++) {
    batch.getMatrixAt(i, transform)
    const expected = i === 0 ? a : i === 1 ? b : joint.getCenter(new Vector3())
    assert.ok(vertex.setFromMatrixPosition(transform).distanceTo(expected) < 1e-6)
    for (let j = 0; j < positions.count; j++) {
      vertex.fromBufferAttribute(positions, j).applyMatrix4(transform)
      const center = i < 2 ? expected : joint.closestPointToPoint(vertex, true, new Vector3())
      assert.ok(vertex.distanceTo(center) <= (i === 0 ? 0.01 : 0.0065))
    }
  }
  mask.dispose()
})

test('no phantom bridges across fingers, untracked joints or implausible gaps', () => {
  const mask = new HandMask()
  const a = pose(new Vector3(0, 0, -0.3), 0.008),
    b = pose(new Vector3(0.025, 0, -0.3), 0.007)
  render(mask, { [tip]: a, 'thumb-tip': b })
  assert.equal(mask.root.count, 2)
  render(mask, { [tip]: a, 'index-finger-phalanx-intermediate': b })
  assert.equal(mask.root.count, 2)
  render(mask, { [tip]: a, [distal]: pose(new Vector3(1, 0, -0.3), 0.01) })
  assert.equal(mask.root.count, 2)
  render(mask, { [tip]: a, [distal]: b })
  assert.equal(mask.root.count, 3)
  render(mask, { [tip]: a, [distal]: new Error('tracking stopped') })
  assert.equal(mask.root.count, 1)
  render(mask, {})
  assert.equal(mask.root.count, 0)
  assert.equal(mask.root.visible, false)
  mask.dispose()
})

test('corrupt or absent poses never reuse the last mask, and release is idempotent', () => {
  const mask = new HandMask(),
    batch = mask.root
  const parent = new Group()
  parent.add(batch)
  const valid = new Vector3(0.14, 0, -0.37)
  render(mask, { [tip]: pose(valid, 0.009) })
  assert.ok(batch.visible)
  mask.update({} as XRFrame, space, new Map() as XRHand)
  assert.equal(batch.visible, false)
  render(mask, {
    wrist: pose(valid, NaN),
    'thumb-tip': pose(valid),
    [tip]: pose(valid, -0.006),
    [distal]: pose(new Vector3(Infinity, 0, 0), 0.008),
    'ring-finger-tip': pose(valid, 0.9),
    'middle-finger-tip': pose(valid, 0.008, true),
  })
  assert.equal(batch.count, 0)
  assert.equal(batch.visible, false)
  let disposals = 0
  batch.addEventListener('dispose', () => disposals++)
  batch.geometry.addEventListener('dispose', () => disposals++)
  batch.material.addEventListener('dispose', () => disposals++)
  mask.dispose()
  mask.dispose()
  assert.equal(disposals, 3)
  assert.equal(batch.parent, null)
})
