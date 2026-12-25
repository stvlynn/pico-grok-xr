// Chromium / Playwright fixture only. No Three.js hooks or fake renderer.
// Install using page.addInitScript(installXR) before visiting a localhost page.
export function installXR() {
  const opts = {
    plane: true,
    hit: true,
    anchors: true,
    anchorTracked: true,
    viewerTracked: true,
    center: [0, -0.43, -0.66],
    size: [1.1, 0.66],
    manual: false,
    maxWidth: 960,
    fov: 78,
    hz: 60,
    floor: -1.3,
  }
  const desk = (x = 0, y = 0, z = 0) => [x + opts.center[0], y + opts.center[1], z + opts.center[2]]
  const event = (type, data) => Object.assign(new Event(type), data)
  const unsupported = () => new DOMException('Unsupported in this test', 'NotSupportedError')
  const transform = ([x, y, z] = [0, 0, 0], q) => new XRRigidTransform({ x, y, z }, q)
  const identity = transform()
  function lookAt(from, to) {
    const [x, y, z] = to.map((v, i) => v - from[i])
    const pitch = Math.atan2(y, Math.hypot(x, z)) / 2,
      yaw = Math.atan2(-x, -z) / 2
    const a = Math.sin(pitch),
      b = Math.cos(pitch),
      c = Math.sin(yaw),
      d = Math.cos(yaw)
    return transform(from, { x: a * d, y: b * c, z: -a * c, w: b * d })
  }
  // Keep transforms in a shared physical space. A reference-space reset changes
  // the local origin without moving the viewer, detected table or anchors.
  function compose(first, second) {
    const a = first.orientation,
      b = second.orientation
    return new XRRigidTransform(DOMMatrix.fromFloat32Array(first.matrix).transformPoint(second.position), {
      x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
      z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
      w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    })
  }
  let viewer = lookAt([0, 0, 0], desk())
  let session

  class Reference extends EventTarget {
    constructor(type, offset = identity) {
      super()
      this.type = type
      this.offset = offset
    }
    get world() {
      return compose(this.type === 'viewer' ? viewer : session.origin, this.offset)
    }
    getOffsetReferenceSpace(offset) {
      const ref = new Reference(this.type, compose(this.offset, offset))
      session.refs.add(ref)
      return ref
    }
  }
  class Plane {
    orientation = 'horizontal'
    semanticLabel = 'table'
    planeSpace = { world: transform(opts.center) }
    lastChangedTime = performance.now()
    polygon = [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ].map(([x, z]) => new DOMPointReadOnly((x * opts.size[0]) / 2, 0, (z * opts.size[1]) / 2))
  }
  let plane = new Plane()
  class Anchor {
    constructor(world) {
      this.anchorSpace = { world, kind: 'anchor' }
      this.tracked = session.anchors
      this.tracked.add(this)
    }
    delete() {
      this.tracked.delete(this)
    }
  }
  class Layer {
    framebuffer = null // Three binds Chromium's actual default framebuffer.
    fixedFoveation = 0
    ignoreDepthValues = true
    constructor(_, gl) {
      const scale = Math.min(1, opts.maxWidth / gl.drawingBufferWidth)
      this.framebufferWidth = Math.round(gl.drawingBufferWidth * scale)
      this.framebufferHeight = Math.round(gl.drawingBufferHeight * scale)
    }
    getViewport() {
      return { x: 0, y: 0, width: this.framebufferWidth, height: this.framebufferHeight }
    }
  }
  class Frame {
    constructor(s, time) {
      this.session = s
      this.predictedDisplayTime = time
    }
    getPose(space, base) {
      if (!space?.world || !base || (space.kind === 'anchor' && !opts.anchorTracked)) return null
      return { transform: compose(base.world.inverse, space.world), emulatedPosition: false }
    }
    getViewerPose(base) {
      if (!opts.viewerTracked) return null
      const head = this.getPose({ world: viewer }, base)
      const { depthNear: n, depthFar: f, baseLayer } = this.session.renderState
      const aspect = baseLayer.framebufferWidth / baseLayer.framebufferHeight
      const k = 1 / Math.tan((opts.fov * Math.PI) / 360)
      const projectionMatrix = new Float32Array([
        k / aspect,
        0,
        0,
        0,
        0,
        k,
        0,
        0,
        0,
        0,
        (n + f) / (n - f),
        -1,
        0,
        0,
        (2 * n * f) / (n - f),
        0,
      ])
      return { ...head, views: [{ eye: 'none', transform: head.transform, projectionMatrix }] }
    }
    getJointPose(joint, base) {
      return { ...this.getPose(joint, base), radius: 0.008 }
    }
    get detectedPlanes() {
      return new Set(opts.plane ? [plane] : [])
    }
    get trackedAnchors() {
      return opts.anchorTracked ? this.session.anchors : new Set()
    }
    async createAnchor(pose, base) {
      if (!opts.anchors) throw unsupported()
      return new Anchor(compose(base.world, pose))
    }
    getHitTestResults(source) {
      if (!opts.hit || !source || source.cancelled) return []
      const matrix = DOMMatrix.fromFloat32Array(source.space.world.matrix)
      const p = matrix.transformPoint(source.ray.origin)
      const d = matrix.transformPoint(source.ray.direction)
      const [cx, cy, cz] = opts.center,
        t = (cy - p.y) / d.y
      const x = p.x + t * d.x,
        z = p.z + t * d.z
      if (
        !(t > 0) ||
        !Number.isFinite(t) ||
        Math.abs(x - cx) > opts.size[0] / 2 ||
        Math.abs(z - cz) > opts.size[1] / 2
      )
        return []
      const hit = { world: transform([x, cy, z]) }
      return [{ getPose: base => this.getPose(hit, base), createAnchor: () => this.createAnchor(identity, hit) }]
    }
  }

  class Session extends EventTarget {
    environmentBlendMode = 'alpha-blend'
    visibilityState = 'visible'
    interactionMode = 'world-space'
    renderState = { depthNear: 0.018, depthFar: 45 }
    refs = new Set()
    origin = identity
    inputSources = []
    anchors = new Set()
    callbacks = new Map()
    serial = 0
    count = 0
    start = performance.now()
    constructor(init) {
      super()
      this.requested = [...(init.requiredFeatures || []), ...(init.optionalFeatures || [])]
      this.enabledFeatures = ['viewer', 'local', 'plane-detection', 'hit-test', 'hand-tracking', 'anchors'].filter(
        f => (f === 'viewer' || f === 'local' || this.requested.includes(f)) && (f !== 'anchors' || opts.anchors),
      )
    }
    updateRenderState(params) {
      Object.assign(this.renderState, params)
    }
    async requestReferenceSpace(type) {
      if (!['local', 'viewer', 'local-floor'].includes(type)) throw unsupported()
      const ref = new Reference(type, type === 'local-floor' ? transform([0, opts.floor, 0]) : identity)
      this.refs.add(ref)
      return ref
    }
    async requestHitTestSource({ space, offsetRay }) {
      return {
        space,
        ray: offsetRay || new XRRay(),
        cancel() {
          this.cancelled = true
        },
      }
    }
    requestAnimationFrame(callback) {
      if (!this.ended) this.callbacks.set(++this.serial, callback)
      this.schedule()
      return this.serial
    }
    cancelAnimationFrame(id) {
      this.callbacks.delete(id)
    }
    schedule() {
      if (!this.raf && !opts.manual && this.callbacks.size) this.raf = requestAnimationFrame(() => this.step())
    }
    step() {
      this.raf = 0
      const now = this.start + (++this.count * 1000) / opts.hz
      const frame = new Frame(this, now)
      const callbacks = [...this.callbacks.values()]
      this.callbacks.clear()
      for (const callback of callbacks) if (!this.ended) callback(now, frame)
    }
    async end() {
      if (this.ended) return
      this.ended = true
      cancelAnimationFrame(this.raf)
      this.callbacks.clear()
      await Promise.resolve() // Deliver end after any in-progress XR frame returns.
      this.dispatchEvent(new Event('end'))
      this.anchors.clear()
    }
  }
  const xr = Object.assign(new EventTarget(), {
    async isSessionSupported(mode) {
      return mode === 'immersive-ar'
    },
    async requestSession(mode, init = {}) {
      if (mode !== 'immersive-ar') throw unsupported()
      if (session && !session.ended) throw new DOMException('Session still active', 'InvalidStateError')
      session = new Session(init)
      return session
    },
  })
  Object.defineProperty(navigator, 'xr', { value: xr, configurable: true })
  // Force Three's XRWebGLLayer path, avoiding the native compositor-only Layers API.
  Object.assign(window, {
    XRWebGLBinding: undefined,
    XRWebGLLayer: Layer,
    XRFrame: Frame,
    XRSession: Session,
    XRPlane: Plane,
    XRAnchor: Anchor,
    XRReferenceSpace: Reference,
  })
  WebGL2RenderingContext.prototype.makeXRCompatible = async () => {}

  function inputRay(kind, ray) {
    let source = session.inputSources[0]
    if (source?.kind !== kind) {
      const removed = session.inputSources
      const isHand = kind === 'hand'
      source = {
        kind,
        handedness: 'right',
        targetRayMode: 'tracked-pointer',
        profiles: [isHand ? 'generic-hand-select' : 'generic-trigger'],
        targetRaySpace: { world: ray },
        gripSpace: { world: ray },
        hand: isHand ? new Map() : null,
        gamepad: isHand
          ? null
          : {
              mapping: 'xr-standard',
              axes: [0, 0, 0, 0],
              buttons: Array.from({ length: 6 }, () => ({ pressed: false, touched: false, value: 0 })),
            },
      }
      session.inputSources = [source]
      session.dispatchEvent(event('inputsourceschange', { added: [source], removed }))
    } else source.targetRaySpace.world = source.gripSpace.world = ray
    return source
  }
  function press(down) {
    const source = session.inputSources[0]
    if (!source) throw new Error('Set the controller or hand pose first')
    source.pressed = down
    if (source.gamepad)
      Object.assign(source.gamepad.buttons[0], { pressed: down, touched: down, value: Number(down) })
    const frame = new Frame(session, session.start + (session.count * 1000) / opts.hz)
    for (const type of down ? ['selectstart'] : ['select', 'selectend']) {
      session.dispatchEvent(event(type, { inputSource: source, frame }))
    }
  }
  window.syntheticXR = {
    desk,
    configure(options) {
      Object.assign(opts, options)
      if (options.center || options.size) plane = new Plane()
      if (session?.raf && opts.manual) {
        cancelAnimationFrame(session.raf)
        session.raf = 0
      }
      session?.schedule()
    },
    get session() {
      return session
    },
    state() {
      const source = session?.inputSources[0]
      return {
        active: !!session && !session.ended,
        frames: session?.count ?? 0,
        requested: session?.requested,
        features: session?.enabledFeatures,
        anchors: session?.anchors.size ?? 0,
        input: source?.kind,
        pressed: !!source?.pressed,
        plane: opts.plane,
        hit: opts.hit,
      }
    },
    async frames(n = 2) {
      const current = session
      if (!current) throw new Error('No synthetic XR session')
      for (let i = 0; i < n; i++) {
        if (current.ended) break
        if (opts.manual) {
          current.step()
          await Promise.resolve()
        } else
          await new Promise(resolve => {
            const done = () => {
              current.removeEventListener('end', done)
              resolve()
            }
            current.addEventListener('end', done)
            current.requestAnimationFrame(done)
          })
      }
    },
    viewer(position, target = desk()) {
      viewer = lookAt(position, target)
    },
    reset(offset = [0, 0, 0]) {
      const shift = transform(offset)
      session.origin = compose(session.origin, shift)
      for (const ref of session.refs)
        if (ref.type !== 'viewer') {
          ref.dispatchEvent(event('reset', { referenceSpace: ref, transform: shift }))
        }
    },
    controller(target = desk(), origin = [0.14, -0.1, -0.12]) {
      inputRay('controller', lookAt(origin, target))
    },
    down() {
      press(true)
    },
    up() {
      press(false)
    },
    async select(target = desk()) {
      this.controller(target)
      await this.frames()
      if (session.ended) return
      this.down()
      await this.frames()
      if (session.ended) return
      this.up()
      await this.frames()
    },
    hand(tip, pinched = false, target = tip) {
      const d = target.map((v, i) => v - tip[i])
      if (!Math.hypot(...d)) d.splice(0, 3, ...tip.map((v, i) => v - viewer.matrix[12 + i]))
      const len = Math.hypot(...d) || 1
      const back = dist => tip.map((v, i) => v - (d[i] / len) * dist)
      const hand = inputRay('hand', lookAt(back(0.075), target)).hand
      function joint(name, dist, x = 0, y = 0) {
        const p = back(dist)
        p[0] += x
        p[1] += y
        if (!hand.has(name)) hand.set(name, { jointName: name })
        hand.get(name).world = transform(p)
      }
      joint('wrist', 0.17, 0.014, -0.025)
      const fingers = ['index', 'middle', 'ring', 'pinky']
      const bones = ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']
      for (const [i, finger] of fingers.entries()) {
        const offsets = i === 0 ? [0.118, 0.078, 0.045, 0.022, 0] : [0.118, 0.082, 0.092, 0.106, 0.119]
        bones.forEach((bone, j) =>
          joint(finger + '-finger-' + bone, offsets[j], i * 0.016, i === 0 ? 0 : -j * 0.009),
        )
      }
      joint('thumb-metacarpal', 0.12, -0.022)
      joint('thumb-phalanx-proximal', 0.075, -0.033)
      joint('thumb-phalanx-distal', 0.034, pinched ? -0.015 : -0.05)
      joint('thumb-tip', 0, pinched ? -0.007 : -0.061)
    },
    disconnect() {
      const removed = session.inputSources
      session.inputSources = []
      session.dispatchEvent(event('inputsourceschange', { added: [], removed }))
    },
    async end() {
      await session.end()
    },
  }
}
