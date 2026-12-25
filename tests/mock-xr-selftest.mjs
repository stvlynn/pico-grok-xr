// Run with node tests/mock-xr-selftest.mjs. All page responses come from local packages.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { launch } from './preview.mjs'
import { installXR } from './mock-xr.mjs'

const build = dirname(createRequire(import.meta.url).resolve('three'))
const origin = 'http://127.0.0.1:5173/'
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 720, height: 540 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => {
    const url = route.request().url()
    if (url === origin)
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><canvas></canvas>' })
    for (const file of ['three.module.js', 'three.core.js']) {
      if (url === origin + file) return route.fulfill({ path: join(build, file), contentType: 'text/javascript' })
    }
    return route.abort()
  })
  await page.addInitScript(installXR)
  await page.goto(origin)
  const out = await page.evaluate(async () => {
    const T = await import('/three.module.js')
    const x = window.syntheticXR
    const r = new T.WebGLRenderer({ canvas: document.querySelector('canvas'), alpha: true })
    r.setSize(720, 540)
    r.xr.enabled = true
    r.xr.setReferenceSpaceType('local')
    const hand = r.xr.getHand(0),
      controller = r.xr.getController(0)
    const events = []
    for (const type of ['selectstart', 'select', 'selectend'])
      controller.addEventListener(type, () => events.push(type))
    for (const type of ['pinchstart', 'pinchend']) hand.addEventListener(type, () => events.push(type))
    const camera = new T.PerspectiveCamera(70, 4 / 3, 0.018, 45)
    const cube = new T.Mesh(new T.BoxGeometry(0.1, 0.1, 0.1), new T.MeshBasicMaterial({ color: 'red' }))
    cube.position.fromArray(x.desk())
    const scene = new T.Scene().add(cube)
    const s = await navigator.xr.requestSession('immersive-ar', {
      optionalFeatures: ['anchors', 'hit-test', 'hand-tracking', 'plane-detection'],
    })
    const viewer = await s.requestReferenceSpace('viewer'),
      hits = await s.requestHitTestSource({ space: viewer })
    const gl = r.getContext(),
      pixel = new Uint8Array(4)
    let last
    r.setAnimationLoop((time, frame) => {
      if (!frame) return
      last = frame
      r.render(scene, camera)
      gl.readPixels(360, 270, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    })
    await r.xr.setSession(s)
    const local = r.xr.getReferenceSpace()
    local.addEventListener('reset', () => events.push('reset'))
    await x.frames(3)
    const color = Array.from(pixel)
    const hit = last.getHitTestResults(hits)[0]
    const anchor = await hit.createAnchor()
    const table = [...last.detectedPlanes][0]
    const pose = space => Array.from(last.getPose(space, local).transform.matrix.slice(12))
    const plane = pose(table.planeSpace)
    await x.select()
    x.hand(x.desk(0, 0.08), true)
    await x.frames()
    x.hand(x.desk(0.08, 0.14), false)
    await x.frames()
    x.disconnect()
    x.reset([0.1, 0, 0])
    x.configure({ plane: false, hit: false, manual: true })
    const count = x.state().frames
    await x.frames(3)
    const afterReset = pose(anchor.anchorSpace)
    const hidden = !last.detectedPlanes.size && !last.getHitTestResults(hits).length
    const stepped = x.state().frames - count
    x.configure({ anchorTracked: false })
    await x.frames(1)
    const lost = !last.trackedAnchors.size && !last.getPose(anchor.anchorSpace, local)
    anchor.delete()
    await x.end()
    r.setAnimationLoop(null)
    r.dispose()
    return {
      color,
      events,
      plane,
      afterReset,
      hidden,
      stepped,
      lost,
      error: gl.getError(),
      ended: !r.xr.isPresenting,
    }
  })
  assert.deepEqual(errors, [])
  assert.deepEqual(out.color, [255, 0, 0, 255])
  assert.deepEqual(out.events, ['selectstart', 'select', 'selectend', 'pinchstart', 'pinchend', 'reset'])
  const round = values => values.map(v => Math.round(100 * v) / 100)
  assert.deepEqual(round(out.plane), [0, -0.43, -0.66, 1])
  assert.deepEqual(round(out.afterReset), [-0.1, -0.43, -0.66, 1])
  assert.ok(out.hidden && out.lost && out.ended)
  assert.equal(out.stepped, 3)
  assert.equal(out.error, 0)
  console.log('Synthetic XR fixture passed with Chromium WebGL2 and Three.js')
} finally {
  await browser.close()
}
