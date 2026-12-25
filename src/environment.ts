import { DirectionalLight, HemisphereLight, type Object3D } from 'three'

// Virtual light only. Immersive mode leaves every unoccupied pixel transparent.
export function lighting(parent: Object3D) {
  const fill = new HemisphereLight(0xfff8fa, 0xcdd5e8, 1.97)
  const key = new DirectionalLight(0xfff2e4, 2.04)
  key.position.set(-3, 5, 3)
  const rim = new DirectionalLight(0xe4f6ff, 2.25)
  rim.position.set(2, 3, -4)
  parent.add(fill, key, rim)
}
