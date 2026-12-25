import { Color, Float32BufferAttribute, Mesh, MeshBasicMaterial, SphereGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

function shade(geometry: SphereGeometry, bottom: Color, top = bottom) {
  const position = geometry.getAttribute('position')
  const color = new Color()
  const rgb: number[] = []
  for (let i = 0; i < position.count; i++) {
    color.copy(top).lerp(bottom, ((1 - position.getY(i)) * 0.5) ** 3)
    rgb.push(color.r, color.g, color.b)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(rgb, 3))
  return geometry
}

// The whole eye including the two catchlights is one draw. Bending the lids
// upward or downward changes expression without creating new meshes per frame.
export function makeEye(dark: boolean) {
  const enamel = shade(
    new SphereGeometry(1, 16, 12),
    new Color(dark ? 0xb6c6e8 : 0x514367),
    new Color(dark ? 0xfff8eb : 0x141223),
  )
  const main = shade(new SphereGeometry(1, 8, 6), new Color(0xffffff))
  const dot = shade(new SphereGeometry(1, 6, 4), new Color(0xecf5ff))
  const count = enamel.getAttribute('position').count
  enamel.scale(0.101, 0.193, 0.077)
  main.scale(0.03, 0.031, 0.013).translate(-0.028, 0.078, 0.067)
  dot.scale(0.012, 0.012, 0.007).translate(0.028, 0.026, 0.073)
  const geometry = mergeGeometries([enamel, main, dot])
  const position = geometry.getAttribute('position')
  geometry.morphAttributes.position = [1, -1].map(direction => {
    const lid = position.clone()
    for (let i = 0; i < lid.count; i++) {
      const x = position.getX(i)
      const bow = direction * (0.033 - 6.3 * x * x)
      const z = i < count ? position.getZ(i) * 0.45 : -0.055
      lid.setXYZ(i, 1.19 * x, 0.14 * position.getY(i) + bow, z)
    }
    return lid
  })
  return new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }))
}

export function makeMouth(dark: boolean) {
  const ink = new Color(dark ? 0xfff7ea : 0x2a192c)
  const geometry = shade(new SphereGeometry(1, 16, 10), ink)
  const position = geometry.getAttribute('position')
  const open = position.clone(),
    frown = position.clone()
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    const bow = 0.034 * x * x - 0.015
    position.setXYZ(i, 0.082 * x, 0.019 * y + bow, 0.018 * z)
    frown.setXYZ(i, 0.082 * x, 0.019 * y - bow, 0.018 * z)
    open.setXYZ(i, 0.079 * x, 0.099 * y, 0.026 * z)
  }
  geometry.morphAttributes.position = [open, frown]
  return new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }))
}
