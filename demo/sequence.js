// The camera, hand and microphone events below belong only to the offline shoot.
// World physics, hand hit testing, panel raycasts and Bot reactions run in the app.
import * as T from 'three'
import { Desk } from '../src/model.ts'
import { World } from '../src/world.ts'
import { MixedReality } from '../src/xr.ts'
import { installXR } from '../tests/mock-xr.mjs'
import { createRoom } from './room.js'
import { createHand } from './hand.js'
import { overlay } from './titles.js'

const V = (...xyz) => new T.Vector3(...xyz)
const clamp = t => Math.max(0, Math.min(1, t))
const ease = t => clamp(t) ** 2 * (3 - 2 * clamp(t))
const mix = (a, b, f) => a + (b - a) * f
const phase = (t, start, end) => ease((t - start) / (end - start))
function keyed(t, keys) {
  let frame = keys[0]
  for (let i = 1; i < keys.length; i++) {
    const next = keys[i]
    if (t <= next[0]) return frame.slice(1).map((x, j) => mix(x, next[j + 1], phase(t, frame[0], next[0])))
    frame = next
  }
  return frame.slice(1)
}
// Seconds, eye xyz, target xyz and vertical field of view. Keep the space
// continuous during each action so you can judge physical size and parallax.
const camera = [
  [0, -0.112, 0.417, 0.718, -0.015, 0.117, 0.025, 44],
  [2.72, 0.001, 0.477, 0.77, 0, 0.13, 0, 47],
  [2.76, 0.015, 0.517, 0.813, 0, 0.116, 0.037, 63],
  [3.56, 0.015, 0.512, 0.814, 0, 0.116, 0.037, 63],
  [4.65, -0.008, 0.5, 0.81, 0, 0.18, 0, 57],
  [5.42, -0.012, 0.5, 0.81, 0, 0.18, 0, 57],
  [6.6, 0.043, 0.468, 0.752, 0, 0.126, 0.025, 45],
  [8.15, 0.096, 0.414, 0.663, 0.085, 0.14, 0.108, 42],
  [9.46, 0.125, 0.396, 0.675, 0.1, 0.159, 0.096, 42],
  [10.92, -0.016, 0.475, 0.754, -0.06, 0.112, 0.07, 47],
  [12.75, -0.062, 0.51, 0.786, -0.01, 0.138, 0, 47],
  [14.6, 0.018, 0.46, 0.758, 0, 0.133, 0.01, 44],
  [16.12, 0.032, 0.462, 0.753, 0, 0.303, -0.234, 44],
  [18.45, 0.028, 0.453, 0.736, 0, 0.386, -0.312, 34],
  [21.0, -0.021, 0.44, 0.728, 0, 0.394, -0.31, 33],
  [23.8, -0.038, 0.439, 0.742, 0, 0.389, -0.31, 33],
  [24.5, -0.035, 0.45, 0.742, 0, 0.339, -0.25, 39],
  [25.3, -0.037, 0.484, 0.762, 0, 0.163, -0.015, 48],
  [26.4, 0.006, 0.464, 0.752, 0, 0.258, -0.162, 43],
  [27.2, 0.009, 0.464, 0.752, 0, 0.37, -0.262, 36],
  [30.33, 0.052, 0.455, 0.74, 0, 0.364, -0.245, 37],
  [31.34, 0.05, 0.477, 0.785, 0.014, 0.115, 0, 48],
  [33.49, 0.018, 0.489, 0.775, 0, 0.172, 0.002, 50],
  [36, -0.072, 0.478, 0.726, -0.014, 0.093, 0.046, 48],
]
const taps = [
  // Timestamp, button on the actual app panel, optional fingertip xyz
  [5.07, 'confirm', 0.038, 0.287, 0.35],
  [12.26, 'reset'],
  [20.06, 'send', 0.206, 0.336, 0.258],
  [24.3, 'close', 0.26, 0.361, 0.245],
  [25.64, 'add', 0.043, 0.202, 0.258],
  [26.51, 'custom', 0.188, 0.21, 0.265],
  [27.48, 'nextShape', 0.132, 0.307, 0.249],
  [27.9, 'nextShape', 0.132, 0.307, 0.249],
  [28.32, 'nextShape', 0.132, 0.307, 0.249],
  [28.74, 'nextShape', 0.132, 0.307, 0.249],
  [29.16, 'nextShape', 0.132, 0.307, 0.249],
  [29.84, 'color1', 0.166, 0.313, 0.254],
  [30.55, 'proceed', 0.229, 0.309, 0.259],
  [31.95, 'reset'],
  [33.35, 'bounce', 0.095, 0.212, 0.257],
]

export async function setup({ width, height, hz, logo, audit }) {
  installXR()
  const x = window.syntheticXR
  const stage = document.createElement('canvas')
  document.body.appendChild(stage)
  const film = document.createElement('canvas')
  film.width = width
  film.height = height
  const ctx = film.getContext('2d', { alpha: false })
  const brand = new Image()
  brand.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(logo)
  await brand.decode()
  let seed = 31111
  Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  x.configure({ center: [0, 0, 0], floor: -0.755, manual: true, maxWidth: width, hz, fov: 43 })
  const d = new Desk()
  const w = new World(d, stage)
  const mr = new MixedReality(w)
  const room = createRoom()
  const handScene = new T.Scene()
  const hand = createHand()
  handScene.add(hand.root)
  // Deliberately isolated from the account, network, microphone and storage
  // of the person making the video. Only the built-in demo can answer.
  window.fetch = async (url, opts = {}) => {
    if (url !== '/api/chat/status' || (opts.method ?? 'GET') !== 'GET') throw Error('Unexpected network access')
    return Response.json({ mode: 'demo', label: '本地演示', bots: [] })
  }
  await d.connect()
  if (!d.connected || d.remote || d.status.mode !== 'demo') throw Error('Local demonstration is required')
  let t = -1,
    previous = -2,
    now = 0
  // Virtual time drives demo reply streaming independently of rendering speed.
  const timers = new Map()
  let serial = 0
  window.setTimeout = (cb, delay = 0) => {
    timers.set(++serial, { cb, at: now + delay })
    return serial
  }
  window.clearTimeout = id => timers.delete(id)
  function tick(ms) {
    for (let i = 0; i < 200; i++) {
      const entry = Array.from(timers)
        .filter(([, job]) => job.at <= ms)
        .sort((a, b) => a[1].at - b[1].at)[0]
      if (!entry) break
      timers.delete(entry[0])
      now = entry[1].at
      entry[1].cb()
    }
    now = ms
  }
  let listening
  const v = d.voice
  v.onPoint = true
  // Only illustrate the speech UI. No actual audio is captured or synthesized.
  v.start = async () => {
    if (!d.current || d.current.id !== 'flower' || d.current.active || v.busy)
      throw Error('Unexpected dictation target')
    listening = t
    v.phase = 'listening'
    d.notify('voice')
  }
  function speech() {
    if (listening === undefined) return
    const elapsed = t - listening
    v.elapsed = elapsed
    v.voiced = elapsed > 0.18
    const envelope = phase(elapsed, 0, 0.22) * (1 - phase(elapsed, 1.55, 1.95))
    v.level = envelope * (0.28 + 0.64 * Math.abs(Math.sin(elapsed * 6.1 + 0.6 * Math.sin(elapsed * 14))))
    if (elapsed > 3.46) {
      d.current.draft = '暖暖，给我一个灵感。'
      v.phase = 'review'
      listening = undefined
    } else if (elapsed > 3.1) v.phase = 'decoding'
    d.notify('voice')
  }
  const renderer = w.renderer
  renderer.setPixelRatio(1)
  renderer.setSize(width, height, false)
  const state = []
  d.listeners.add(type => {
    if (type === 'roster' || type === 'focus' || type === 'action') {
      state.push([t.toFixed(2), type, d.selected, d.bots.length])
    }
  })
  await mr.start()
  renderer.autoClear = false
  let render = false,
    frameCount = 0,
    lastStatus = ''
  renderer.setAnimationLoop((_, frame) => {
    if (!frame) return
    mr.step(1 / hz, frame)
    w.step(1 / hz)
    const status = document.getElementById('mr-status').textContent + ' ' + v.phase
    if (status !== lastStatus) {
      state.push([t.toFixed(2), status])
      lastStatus = status
    }
    // The hand visualizer replaces the real hand, so disable the see-through
    // depth stencil here, exclusively in the synthetic compositor.
    for (const tracked of mr.hands.values()) if (tracked.mask) tracked.mask.root.visible = false
    if (!render) return
    renderer.setClearColor(0xfaf6eb, 1)
    renderer.clear()
    renderer.render(room, w.camera)
    renderer.clearDepth()
    renderer.render(w.scene, w.camera)
    if (hand.root.visible) {
      renderer.clearDepth()
      renderer.render(handScene, w.camera)
    }
    frameCount++
  })
  let current
  function pose(tip, closed, dir, pin = closed > 0.63) {
    hand.root.visible = true
    dir.normalize()
    hand.update(tip, closed, dir)
    x.hand(tip.toArray(), pin, tip.clone().add(dir).toArray())
  }
  function stopHand() {
    if (hand.root.visible || x.session.inputSources.length) {
      hand.root.visible = false
      x.disconnect()
    }
    current = undefined
  }
  const look = V()
  function aim(key) {
    const panel = mr.panel
    const k = panel.keys.find(item => item.action === key)
    if (!k) return
    return panel.mesh.localToWorld(
      V((k.x + k.w * 0.5) / 1040 - 0.5, 0.5 - (k.y + k.h * 0.5) / panel.canvas.height, 0),
    )
  }
  const hidden = V(0.41, 0.012, 0.575)
  function track() {
    if (t > 6.3 && t < 11.5) {
      // Make contact near the top right of the purple Bot. Release in motion,
      // leaving the rest of the shot to friction, restitution and gravity.
      const tip = V(
        ...keyed(t, [
          [6.31, 0.41, 0.02, 0.53],
          [7.1, 0.255, 0.171, 0.285],
          [7.52, 0.191, 0.138, 0.196],
          [7.84, 0.191, 0.138, 0.196],
          [8.63, 0.165, 0.298, 0.225],
          [9.36, 0.249, 0.285, 0.203],
          [9.73, 0.304, 0.245, 0.184],
          [10.26, -0.06, 0.157, 0.194],
          [10.86, 0.22, 0.236, 0.328],
          [11.5, 0.417, 0.016, 0.57],
        ]),
      )
      const closed = phase(t, 7.45, 7.78) * (1 - phase(t, 10.04, 10.26))
      const dir = V(-0.48, -0.69, -1)
      pose(tip, closed, dir, t >= 7.68 && t < 10.12)
      return
    }
    if (t >= 13.28 && t <= 16.22) {
      const tip = V(
        ...keyed(t, [
          [13.28, 0.41, 0.013, 0.565],
          [14.04, 0.115, 0.247, 0.307],
          [15.29, 0.097, 0.247, 0.293],
          [16.22, 0.436, 0.05, 0.57],
        ]),
      )
      const target = V(
        ...keyed(t, [
          [13.28, 0.527, 0.025, -0.042],
          [14.19, 0, 0.082, -0.139],
          [15.36, 0, 0.082, -0.139],
          [16.22, 0.72, 0.1, -0.15],
        ]),
      )
      pose(tip, 0, target.sub(tip))
      return
    }
    const i = taps.findIndex((a, j) => {
      const after = taps[j + 1] ? Math.min(0.69, (taps[j + 1][0] - a[0]) / 2) : 0.69
      const before = j ? Math.min(0.68, (a[0] - taps[j - 1][0]) / 2) : 0.68
      return t >= a[0] - before && t <= a[0] + after
    })
    if (i < 0) {
      stopHand()
      return
    }
    const [when, key, px = 0.181, py = 0.203, pz = 0.274] = taps[i]
    const rel = t - when
    const holding = rel >= 0 && rel < 0.139
    const next = taps[i + 1],
      prev = taps[i - 1]
    const continuous = prev && when - prev[0] < 1.38
    const keep = next && next[0] - when < 1.38
    let tip = V(px, py, pz)
    if (continuous && rel < 0)
      tip.lerp(
        V(prev[2] ?? 0.181, prev[3] ?? 0.203, prev[4] ?? 0.274),
        1 - phase(t, prev[0] + 0.115, when - 0.095),
      )
    if (keep && rel >= 0)
      tip.lerp(V(next[2] ?? 0.181, next[3] ?? 0.203, next[4] ?? 0.274), phase(t, when + 0.115, next[0] - 0.095))
    if (!keep && rel >= 0) tip.lerp(hidden, phase(rel, 0.17, 0.67))
    if (!continuous && rel < 0) tip.lerp(hidden, 1 - phase(rel, -0.67, -0.13))
    if (!current || current.when !== when) current = { when, from: look.clone() }
    const hit = aim(key)
    if (rel >= 0 && previous < when) {
      if (!hit)
        throw Error(
          'Missing XR button ' + key + ' at ' + t + ' | ' + mr.panel.keys.map(k => k.action) + ' ' + lastStatus,
        )
      state.push([t.toFixed(2), 'pinch', key])
    }
    if (hit && previous < when) {
      const start = continuous ? Math.max(-0.35, (prev[0] - when) / 2) : -0.58
      look.lerpVectors(continuous ? current.from : V(0.45, 0.28, 0.02), hit, phase(rel, start, -0.049))
    }
    const closed = phase(rel, -0.153, 0.038) * (1 - phase(rel, 0.082, 0.217))
    pose(tip, closed, look.clone().sub(tip), holding)
  }
  function cameraPose(time) {
    const [x0, y, z, a, b, c, fov] = keyed(time, camera)
    const drift = 0.0035 * Math.sin(time * 2.2)
    x.viewer([x0 + drift, y + 0.003 * Math.cos(time * 2.04), z], [a, b + 0.0015 * Math.sin(time * 1.64), c])
    x.configure({ fov })
  }
  cameraPose(0)
  await x.frames(3)
  if (mr.place.phase !== 'review') throw Error('Failed to measure simulated plane: ' + mr.place.phase)
  mr.place.confirm(new XRFrame(x.session, 0))
  d.play('reset')
  stopHand()
  await x.frames(hz)
  const total = 36 * hz
  async function frameAt(frameNumber, shouldDraw) {
    if (frameNumber >= total) throw Error('Frame out of range')
    previous = t
    t = frameNumber / hz
    if (previous < 2.75 && t >= 2.75) {
      mr.place.reset()
      x.configure({ plane: false })
    }
    if (previous < 3.25 && t >= 3.25) x.configure({ plane: true })
    // Use the app's nameplate preference for the close shots, where a tag
    // in the front row would cover another Bot's face.
    d.names = t >= 12.25 && t < 30.56
    cameraPose(t)
    tick(t * 1000)
    speech()
    track()
    render = shouldDraw
    await x.frames(1)
    if (!shouldDraw) return
    ctx.drawImage(stage, 0, 0, width, height)
    const img = (type = 'image/jpeg') => film.toDataURL(type, 0.954).split(',')[1]
    const screenshot = audit.has(frameNumber)
    overlay(ctx, brand, t, true)
    let still
    if (screenshot) still = img('image/png')
    overlay(ctx, brand, t, false)
    return { jpg: img(), still }
  }
  function result() {
    const questions = d.bots.find(bot => bot.id === 'flower').history
    const checks = [
      d.bots.length === 6,
      d.bots.at(-1).shape === 'cloud',
      questions.length === 2,
      questions[0]?.content.includes('灵感'),
      questions[1]?.content.length > 10,
      state.some(s => s[1].includes('拿起 星宝')),
    ]
    return { ok: checks.every(Boolean), checks, state, questions, frameCount }
  }
  return { frameAt, result, total }
}
window.setup = async ({ shots, ...args }) => (window.shoot = await setup({ ...args, audit: new Set(shots) }))
