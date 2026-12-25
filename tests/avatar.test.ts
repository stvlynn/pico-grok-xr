import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Group, Mesh, Raycaster, Vector3 } from 'three'
import { createAvatar, SHAPES, type AvatarState } from '../src/avatar.ts'

const idle: AvatarState = { mood: 'idle', gazeX: 0, gazeY: 0, speed: 0, impact: 0 }

test('26 closed 3D bodies fit the tabletop colliders and render budget', () => {
  assert.equal(SHAPES.length, 26)
  assert.equal(new Set(SHAPES.map(shape => shape.id)).size, SHAPES.length)
  const point = new Vector3(),
    normal = new Vector3()
  for (const { id } of SHAPES) {
    const avatar = createAvatar(id, '#ffca43', 23)
    const body = avatar.root.getObjectByName(id) as Mesh
    const { position, normal: normals } = body.geometry.attributes
    const bounds = new Box3().setFromObject(avatar.root, true)
    assert.ok(Math.abs(bounds.min.y + 1) < 1e-5, id)
    assert.ok(bounds.max.x <= 1.2 && bounds.min.x >= -1.2 && bounds.max.y <= 1.2, id)
    assert.ok(bounds.max.z > 0.66 && bounds.min.z < -0.66, id)
    // The body is a seamless triangulated sphere topologically.
    assert.equal(body.geometry.index!.count / 3, 2 * position.count - 4, id)
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i)
      normal.fromBufferAttribute(normals, i)
      assert.ok(point.dot(normal) > 0, id)
    }
    let triangles = 0,
      meshes = 0
    avatar.root.traverse(o => {
      if (o instanceof Mesh) {
        meshes++
        triangles += o.geometry.index!.count / 3
      }
    })
    assert.ok(meshes <= 6 && triangles <= 9000, id)
    avatar.dispose()
  }
})

test('gaze stays on each curved surface even at maximum deflection', () => {
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1))
  for (const { id } of SHAPES) {
    const a = createAvatar(id, '#66b9ff', 194)
    const body = a.root.getObjectByName(id) as Mesh
    for (const direction of [-1, 1]) {
      const state = { ...idle, gazeX: direction, gazeY: direction, reduced: true }
      for (let i = 0; i < 60; i++) a.update(1 / 72, state)
      a.root.updateMatrixWorld()
      for (const name of ['left', 'right', 'mouth']) {
        const feature = a.root.getObjectByName(name)!
        feature.getWorldPosition(ray.ray.origin)
        ray.ray.origin.z += 1
        const [hit] = ray.intersectObject(body)
        assert.ok(hit && Math.abs(hit.distance - 1) < 0.01, id + ' ' + name)
      }
    }
    a.dispose()
  }
})

test('an impact squashes and rebounds without changing the rigid body transform', () => {
  for (const hz of [60, 72, 90, 120]) {
    const a = createAvatar('flower', '#ffca43', 71)
    a.root.position.set(0.17, 0.08, -0.06)
    a.root.scale.setScalar(0.08)
    a.root.rotation.set(-0.24, 0.7, 0)
    a.root.updateMatrix()
    const matrix = a.root.matrix.clone()
    const pose = a.root.children[0]
    a.update(1 / hz, { ...idle, impact: 1 })
    assert.ok(pose.scale.y < 0.91)
    assert.ok(Math.abs(pose.scale.x * pose.scale.y * pose.scale.z - 1) < 1e-6)
    let rebound = 0
    for (let i = 0; i < hz; i++) {
      a.update(1 / hz, idle)
      rebound = Math.max(rebound, pose.scale.y)
    }
    assert.ok(rebound > 1.02 && Math.abs(1 - pose.scale.y) < 0.03)
    a.root.updateMatrix()
    assert.deepEqual(a.root.matrix, matrix)
    a.dispose()
  }
})

test('mood transitions include expressive eyelids, speech and reduced-motion rest', () => {
  const a = createAvatar('star', '#b295ff', 303)
  const face = a.root.children[0]
  const eye = a.root.getObjectByName('left') as Mesh
  const mouth = a.root.getObjectByName('mouth') as Mesh
  function step(mood: AvatarState['mood'], reduced = false) {
    const state = { ...idle, mood, reduced }
    for (let i = 0; i < 72; i++) a.update(1 / 72, state)
  }
  step('held')
  assert.ok(face.scale.y > 1.05)
  step('hover')
  assert.ok(eye.scale.x > 1.05)
  step('thinking')
  assert.ok(Math.abs(face.rotation.z) > 0.08)
  step('speaking')
  assert.ok(mouth.morphTargetInfluences![0] > 0.11)
  step('happy')
  assert.ok(eye.morphTargetInfluences![0] > 0.95)
  step('sleep')
  assert.ok(eye.morphTargetInfluences![1] > 0.95)
  step('error')
  assert.ok(mouth.morphTargetInfluences![1] > 0.95)
  step('idle', true)
  step('idle', true)
  for (let i = 0; i < 720; i++) {
    a.update(1 / 72, { ...idle, reduced: true, impact: i % 2 })
    assert.ok(eye.morphTargetInfluences![0] < 1e-5)
    assert.ok(face.position.length() < 1e-5 && face.quaternion.w === 1)
  }
  a.dispose()
})

test('shared buffers are disposed once and external attachments stay intact', () => {
  const a = createAvatar('leaf', '#5cd7a7', 1)
  const label = new Group()
  a.root.add(label)
  const left = a.root.getObjectByName('left') as Mesh
  const right = a.root.getObjectByName('right') as Mesh
  assert.equal(left.geometry, right.geometry)
  let count = 0
  left.geometry.addEventListener('dispose', () => count++)
  a.dispose()
  assert.equal(count, 1)
  assert.deepEqual(a.root.children, [label])
})
