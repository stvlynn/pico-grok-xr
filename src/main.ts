import './style.css'
import { Desk } from './model'
import { World } from './world'

import { MixedReality } from './xr'
import { Interface } from './ui'
import { pointer } from './pointer'
try {
  const desk = new Desk()
  const world = new World(desk, document.querySelector('canvas')!)
  const xr = new MixedReality(world)
  pointer(world)
  const ui = new Interface(world, xr)
  void desk.connect()
  let last = 0
  world.renderer.setAnimationLoop((time, frame) => {
    const dt = Math.min(0.06, Math.max(0, (time - last) * 0.001))
    last = time
    if (frame) xr.step(dt, frame)
    world.step(dt)
    ui.update()
    world.renderer.render(world.scene, world.camera)
    document.getElementById('loading')?.remove()
  })
  addEventListener('pagehide', () => {
    desk.voice.cancel()
    desk.persist()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && desk.voice.busy && !world.xr) desk.voice.cancel()
  })
} catch (err) {
  console.error(err)
  document.getElementById('loading')!.textContent = '无法启动 3D 场景，请开启 WebGL 2 硬件加速并刷新。'
}
