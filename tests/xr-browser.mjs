// npm run dev, then node tests/xr-browser.mjs. The real app runs in a new
// browser profile. Only the headset API and the local demo status are fixtures.
import assert from 'node:assert/strict'
import { withSampleMicrophone } from './preview.mjs'
import { installXR } from './mock-xr.mjs'

const url = new URL(process.env.URL || 'http://127.0.0.1:5173/')
const browser = await withSampleMicrophone(url)
let recordings = 0
const page = await browser.newPage({ viewport: { width: 800, height: 600 }, serviceWorkers: 'block' })
const errors = []
try {
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 300))
  })
  await page.route('**/*', route => {
    const request = route.request(),
      target = new URL(request.url())
    if (target.origin === url.origin && target.pathname === '/api/voice' && request.method() === 'POST') {
      recordings++
      return route.continue()
    }
    if (target.origin !== url.origin || request.method() !== 'GET') {
      errors.push('Unexpected request: ' + request.method() + ' ' + target.pathname)
      return route.abort()
    }
    if (target.pathname === '/api/chat/status') {
      return route.fulfill({ json: { mode: 'demo', label: '本地演示', bots: [] } })
    }
    return route.continue()
  })
  await page.addInitScript(installXR)
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.locator('#loading').waitFor({ state: 'hidden' })

  async function enter() {
    await page.evaluate(() => window.syntheticXR.configure({ plane: false, hit: true, manual: false }))
    await page.locator('#xr').click()
    await page.waitForFunction(() => document.querySelector('#mr-status')?.textContent === '识别桌面')
    await page.evaluate(() => window.syntheticXR.configure({ manual: true }))
  }
  await enter()
  const colors = await page.evaluate(async () => {
    const x = window.syntheticXR
    const gl = document.querySelector('#stage').getContext('webgl2')
    // Sample the actual XR framebuffer before Chromium composites it. The
    // orange/yellow toys must stay hidden even when a table is in review.
    async function warmPixels() {
      await x.frames(1)
      const w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight
      const data = new Uint8Array(w * h * 4)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data)
      let count = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 190 && data[i + 1] > 90 && data[i + 2] < 130 && data[i + 3] > 200) count++
      }
      return count
    }
    function expect(expected) {
      const status = document.querySelector('#mr-status').textContent
      if (status !== expected) throw Error('Expected ' + expected + ', got ' + status)
    }
    for (const f of ['plane-detection', 'hit-test', 'hand-tracking', 'anchors']) {
      if (!x.state().requested.includes(f)) throw Error('App did not request ' + f)
    }
    await x.frames(14)
    expect('识别桌面') // A hit alone has no usable boundary.
    x.configure({ plane: true, size: [0.2, 0.1] })
    await x.frames(14)
    expect('识别桌面') // A small, flat object is not a tabletop.
    x.configure({ size: [1.1, 0.66] })
    await x.frames(14)
    expect('确认桌面')
    if (x.state().anchors) throw Error('Anchored before confirmation')
    const before = await warmPixels()
    await x.select()
    const placed = '已放置 107 × 63 cm'
    expect(placed)
    if (x.state().anchors !== 1) throw Error('No anchor after confirmation')
    const after = await warmPixels()

    const start = x.desk(-0.158, 0.083, 0.153),
      destination = x.desk(-0.336, 0.083, 0.14)
    x.hand(start, false)
    await x.frames()
    x.hand(start, true)
    await x.frames()
    expect(placed + ' · 拿起 小芽')
    x.hand(x.desk(-0.235, 0.174, 0.15), true)
    await x.frames(5)
    x.hand(destination, true)
    await x.frames(14)
    x.hand(destination, false)
    await x.frames(3)
    expect(placed)
    // A new direct grip at the destination confirms the physical object moved.
    x.viewer([0.1, 0.02, 0.01])
    x.hand(destination, true)
    await x.frames()
    expect(placed + ' · 拿起 小芽')
    x.disconnect()
    await x.frames()
    expect(placed)
    x.viewer([0, 0, 0])
    x.hand([0, -0.14, -0.3], false, x.desk(0, 0.082, -0.138))
    await x.frames(20)
    expect(placed)
    await x.frames(36)
    expect(placed + ' · 对话 暖暖')
    x.disconnect()
    await x.select([0.147, -0.144, -1.016]) // Demo question on the spatial panel.
    return { before, after }
  })
  assert.equal(colors.before, 0)
  assert.ok(colors.after > 100, 'No visible toys after table confirmation')
  await page.waitForFunction(
    () => {
      const log = JSON.parse(localStorage.getItem('mochi.2.log.demo.flower') || '[]')
      return log[0]?.content === '给我一个灵感' && log[1]?.role === 'assistant' && !!log[1].content
    },
    undefined,
    { timeout: 6000 },
  )
  await page.evaluate(async () => {
    const x = window.syntheticXR
    function expect(expected) {
      const status = document.querySelector('#mr-status').textContent
      if (status !== expected) throw Error('Expected ' + expected + ', got ' + status)
    }
    await x.select([0.271, 0.138, -1.014]) // Close the chat panel.
    expect('已放置 107 × 63 cm')
    await x.select(x.desk(0.158, 0.077, 0.153))
    expect('已放置 107 × 63 cm · 对话 星宝')
  })
  assert.equal(recordings, 0)
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/voice', { timeout: 36000 })
  await page.evaluate(() => window.syntheticXR.select([-0.188, -0.128, -1.016]))
  const res = await response
  const data = await res.json()
  assert.equal(res.status(), 200, data.error)
  assert.match(data.text, /昨天|monday/i)
  assert.equal(recordings, 1)
  assert.equal(
    await page.evaluate(() => localStorage.getItem('mochi.2.log.demo.star')),
    null,
    'Nothing sent before confirmation',
  )
  await page.evaluate(async () => {
    const x = window.syntheticXR
    await x.frames(3)
    await x.select([0.158, -0.139, -1.016])
  })
  await page.waitForFunction(
    text => {
      const log = JSON.parse(localStorage.getItem('mochi.2.log.demo.star') || '[]')
      return log[0]?.content === text && !!log[1]?.content
    },
    data.text,
    { timeout: 6000 },
  )
  await page.evaluate(async () => {
    const x = window.syntheticXR
    function expect(expected) {
      const status = document.querySelector('#mr-status').textContent
      if (status !== expected) throw Error('Expected ' + expected + ', got ' + status)
    }
    x.configure({ anchorTracked: false, plane: false, hit: false })
    await x.frames(110)
    expect('识别桌面')
    if (x.state().anchors) throw Error('Stale anchor after tracking loss')
    x.configure({ anchorTracked: true, plane: true })
    await x.frames(14)
    expect('确认桌面') // Plane detection with no hit test.
    await x.select()
    expect('已放置 107 × 63 cm')
    x.configure({ plane: false, anchors: false })
    x.reset([0.015, 0, 0])
    await x.frames(3)
    expect('识别桌面')
    if (x.state().anchors) throw Error('Reference reset left a stale anchor')
    await x.select()
    expect('手动标定 1')
    async function sample(u, v) {
      const tip = x.desk(u, 0.008, v)
      for (const pinch of [false, true, false]) {
        x.hand(tip, pinch)
        await x.frames()
      }
    }
    await sample(-0.38, 0.23)
    expect('手动标定 2')
    await sample(-0.38, 0.23)
    expect('手动标定 2') // Duplicate point rejected.
    await sample(0.38, 0.23)
    expect('手动标定 3')
    await sample(0, -0.23)
    expect('确认桌面')
    await x.select()
    expect('已放置 76 × 46 cm')
    if (x.state().anchors) throw Error('Anchors unavailable in this run')
    // Add a sixth companion from the in-world picker on the smaller table.
    await x.select([-0.225, -0.207, -0.927]) // Add
    await x.select([0.211, -0.148, -0.931]) // Next
    await x.select([0, -0.204, -0.922]) // Place
    const saved = JSON.parse(localStorage.getItem('mochi.2.desk.demo') || '[]')
    if (saved.length !== 6 || saved.at(-1).shape !== 'star') throw Error('XR picker did not save the chosen Bot')
    await x.end()
    expect('')
  })

  await enter() // The previous calibration must not leak across sessions.
  await page.evaluate(() => window.syntheticXR.select([0.177, -0.082, -0.728])) // Exit on the guide panel.
  await page.waitForFunction(
    () => !window.syntheticXR.state().active && !document.documentElement.classList.contains('immersive'),
  )
  assert.equal(await page.locator('#mr-status').textContent(), '')
  assert.ok(await page.locator('#xr').isVisible())
  assert.deepEqual(errors, [])
  console.log(
    'WebXR app passed: placement, hand drag, tracking, controller, demo chat, microphone, local speech recognition, subtitle approval, calibration, picker and re-entry',
    colors,
  )
} catch (error) {
  const state = await page
    .evaluate(() => ({
      status: document.querySelector('#mr-status')?.textContent,
      xr: window.syntheticXR?.state(),
    }))
    .catch(() => null)
  console.error({ state, errors })
  throw error
} finally {
  await browser.close()
}
