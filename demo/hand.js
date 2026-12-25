import * as T from 'three'

const v = (x, y, z) => new T.Vector3(x, y, z)
const forward = v(0, 0, -1)
const mix = T.MathUtils.lerp
const between = (a, b, t) => a.clone().lerp(b, t)

// A loft of elliptical cross sections. Parallel transport keeps the skin from
// twisting as the two distal joints fold back under the palm.
function loft(group, skin, depth, sides, occluders) {
  const mesh = new T.BufferGeometry()
  const shadow = new T.Mesh(mesh, depth)
  const shell = new T.Mesh(mesh, skin)
  shell.frustumCulled = shadow.frustumCulled = false
  group.add(shadow, shell)
  const right = v(1, 0, 0)
  const back = new T.Vector3()
  const point = new T.Vector3()
  const rings = 5
  let positions, fades
  return sections => {
    const rows = (sections.length - 1) * rings
    if (!positions) {
      const n = (rows + 1) * sides
      positions = new T.BufferAttribute(new Float32Array(n * 3), 3).setUsage(T.DynamicDrawUsage)
      fades = new T.BufferAttribute(new Float32Array(n), 1)
      mesh.setAttribute('position', positions)
      mesh.setAttribute('fade', fades)
      mesh.setAttribute('ambient', new T.BufferAttribute(new Float32Array(n), 1))
      const indices = []
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < sides; j++) {
          const a = i * sides + j
          const b = i * sides + ((j + 1) % sides)
          indices.push(a, a + sides, b, b, a + sides, b + sides)
        }
      }
      mesh.setIndex(indices)
    }
    right.set(1, 0, 0)
    const curve = new T.CatmullRomCurve3(sections.map(s => s[0]))
    for (let i = 0; i <= rows; i++) {
      const u = i / rows
      const center = curve.getPoint(u)
      const axis = curve.getTangent(u)
      right.addScaledVector(axis, -right.dot(axis)).normalize()
      back.crossVectors(right, axis)
      const segment = Math.min(sections.length - 2, Math.floor(i / rings))
      const a = sections[segment],
        b = sections[segment + 1]
      const t = i / rings - segment
      const size = k => {
        const width = s => s[k] ?? s[1]
        const left = width(sections[segment - 1] ?? a)
        const right = width(sections[segment + 2] ?? b)
        const v0 = (width(b) - left) * 0.5,
          v1 = (right - width(a)) * 0.5
        return mix(width(a), width(b), t * t * (3 - 2 * t)) + t * (1 - t) * (v0 * (1 - t) - v1 * t)
      }
      const w = size(1)
      const h = size(2)
      if (i % rings === 0 && i < rows - rings && h > 7) {
        const reach = Math.max(0, w - h * 0.89)
        for (const x of reach > 7 ? [-reach, 0, reach] : [0]) {
          occluders.push({ center: center.clone().addScaledVector(right, x), radius2: (h * 0.9) ** 2 })
        }
      }
      for (let j = 0; j < sides; j++) {
        const angle = (j * 2 * Math.PI) / sides
        point
          .copy(center)
          .addScaledVector(right, w * Math.cos(angle))
          .addScaledVector(back, h * Math.sin(angle))
        positions.setXYZ(i * sides + j, point.x, point.y, point.z)
        fades.setX(i * sides + j, mix(a[3] ?? 1, b[3] ?? 1, t))
      }
    }
    positions.needsUpdate = fades.needsUpdate = true
    mesh.computeVertexNormals()
  }
}

// Analytic contact shading from spheres inside the phalanges and the palm.
// Recalculated only as the grip changes, never in the fragment shader.
function shade(group, occluders) {
  const point = new T.Vector3(),
    normal = new T.Vector3(),
    ray = new T.Vector3()
  for (const m of group.children) {
    if (!m.material.colorWrite) continue
    const a = m.geometry.attributes
    for (let i = 0; i < a.position.count; i++) {
      point.fromBufferAttribute(a.position, i)
      normal.fromBufferAttribute(a.normal, i)
      let shade = 0
      for (const o of occluders) {
        ray.subVectors(o.center, point)
        const d2 = ray.lengthSq()
        if (d2 > 22 * o.radius2 || d2 < 0.01) continue
        const l = ray.dot(normal)
        if (l > 0) shade += ((o.radius2 / d2 - 1 / 22) * l) / Math.sqrt(d2)
      }
      a.ambient.setX(i, 0.34 + 0.66 * Math.exp(-shade * 0.72))
    }
    a.ambient.needsUpdate = true
  }
}

function finger(base, knuckle, joint, end, width) {
  const start = base.clone().add(v(4, -3, 20))
  const pad = end.clone().sub(joint).normalize()
  const fromTip = d => end.clone().addScaledVector(pad, -d * width)
  return [
    [start, width * 0.6, width * 0.56],
    [base, width * 1.12, width * 1.08],
    [between(base, knuckle, 0.56), width * 0.95],
    [knuckle, width, width * 1.02],
    [between(knuckle, joint, 0.54), width * 0.85],
    [joint, width * 0.84],
    [fromTip(0.85), width * 0.8, width * 0.74],
    [fromTip(0.37), width * 0.68, width * 0.64],
    [fromTip(0.1), width * 0.39, width * 0.37],
    [end, 0.05],
  ]
}

function pose(parts, p) {
  // Local dimensions are millimetres. The tracked point is fixed while the
  // proximal joints and wrist advance into the pinch.
  const z = mix(86, 58, p)
  const pivot = v(0, 0, z)
  const flex = (sections, amount = 1) =>
    sections.map(([point, ...shape], i) => {
      const angle = (typeof amount === 'function' ? amount(i) : amount) * 0.76
      return [
        point
          .sub(pivot)
          .applyAxisAngle(v(1, 0, 0), angle)
          .add(pivot),
        ...shape,
      ]
    })
  parts.palm(
    flex([
      [v(172, -42, z + 225), 43, 33, 0],
      [v(129, -36, z + 180), 38, 29, 0.03],
      [v(92, -28, z + 140), 33, 25, 0.31],
      [v(70, -21, z + 111), 30.5, 21, 0.73],
      [v(57, -15, z + 85), 29, 18.5],
      [v(45, -11, z + 63), 34, 19],
      [v(36, -8, z + 44), 39, 19.8],
      [v(31, -5, z + 26), 42, 17.4],
      [v(28, -3, z + 12), 41, 14.9],
      [v(25, -2, z + 3), 36, 12.1],
      [v(22, -2, z - 4), 27, 8],
      [v(18, -1, z - 9), 0.1],
    ]),
  )
  parts.index(
    flex(finger(v(0, 0, z), v(-1, 5 + 17 * p, 46 - 23 * p), v(-1, 4 + 12 * p, 22 - 17 * p), v(0, 0, 0), 9.8), i =>
      i === 0 ? 1 : 0,
    ),
  )
  const thumbJoint = between(v(-34, -39, 72), v(-22, -25, 21), p)
  const thumbTip = between(v(-40, -39, 45), v(0, 1, 0), p)
  const direction = thumbTip.clone().sub(thumbJoint).normalize()
  const fromTip = d => thumbTip.clone().addScaledVector(direction, -d)
  parts.thumb(
    flex(
      [
        [v(39, -8, z + 60), 8],
        [v(20, -10, z + 47), 17, 15],
        [v(5, -12, z + 33), 15, 14],
        [v(-10, -17 - p * 8, z + 19), 13.5, 13],
        [v(-23, -32, z + 5 - 12 * p), 11.8, 12.3],
        [thumbJoint, 10.5, 10.4],
        [fromTip(12), 9.6, 9],
        [fromTip(7), 9, 8.3],
        [fromTip(3), 7, 6.3],
        [fromTip(0.8), 4, 3.9],
        [thumbTip, 0.05],
      ],
      i => T.MathUtils.clamp(1.7 - i * 0.33, 0, 1),
    ),
  )
  function curled(base, lengths, open, closed, spread, radius) {
    const joints = [base]
    for (let i = 0; i < 3; i++) {
      const bend = T.MathUtils.degToRad(mix(open[i], closed[i], p))
      const axis = v(spread * (i === 0 ? 1 : -0.28), -Math.sin(bend), -Math.cos(bend)).normalize()
      joints.push(joints[i].clone().addScaledVector(axis, lengths[i]))
    }
    return flex(finger(...joints, radius))
  }
  parts.middle(curled(v(21, 0, z - 3), [42, 26, 19], [46, 103, 154], [63, 127, 178], 0.08, 10.2))
  parts.ring(curled(v(41, -2, z + 3), [40, 24, 18], [54, 118, 162], [71, 139, 190], 0.15, 9.4))
  parts.pinky(curled(v(59, -6, z + 12), [32, 18, 16], [62, 126, 170], [76, 149, 201], 0.23, 8.1))
}

export function createHand() {
  const root = new T.Group()
  const body = new T.Group()
  body.scale.setScalar(0.001)
  root.add(body)
  const squeeze = { value: 0 }
  // A prepass leaves just the nearest surface. Interior phalanges and the
  // palm's hidden edges do not show through the translucent silhouette.
  const depth = new T.MeshBasicMaterial({ colorWrite: false })
  const skin = new T.ShaderMaterial({
    uniforms: { squeeze },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      attribute float fade, ambient;
      varying float opacity, occlusion;
      varying vec3 n, eye, p;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        p = position;
        opacity = fade;
        occlusion = ambient;
        eye = -mv.xyz;
        n = normalMatrix * normal;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float opacity, occlusion;
      varying vec3 n, eye, p;
      uniform float squeeze;
      void main() {
        vec3 N = normalize(n);
        float edge = 1. - max(0., dot(N, normalize(eye)));
        float light = smoothstep(-.75, 1., dot(N, normalize(vec3(-.65,.71,.21))));
        float gleam = pow(max(0., dot(N, normalize(vec3(-.41,.42,.87)))), 13.);
        float nearTip = 1. - smoothstep(2., 30., length(p));
        vec3 ice = mix(vec3(.028,.20,.46), vec3(.44,.80,1.), light);
        ice = (ice + gleam * .46) * occlusion;
        ice = mix(ice, vec3(.17,.87,1.), pow(edge, 1.9));
        ice += .63 * pow(edge, 6.) + nearTip * (.39 + .72 * squeeze) * vec3(.45,1.,1.);
        float a = (.66 + .32 * edge * edge + .15 * nearTip) * opacity;
        gl_FragColor = vec4(ice, min(.99, a));
        #include <colorspace_fragment>
      }`,
  })
  const parts = {}
  const occluders = []
  for (const name of ['palm', 'thumb', 'index', 'middle', 'ring', 'pinky']) {
    parts[name] = loft(body, skin, depth, name === 'palm' ? 40 : 24, occluders)
  }
  const feedback = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.ShaderMaterial({
      uniforms: { squeeze },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
      vertexShader: `
      uniform float squeeze;
      varying vec2 coord;
      void main() {
        coord = uv * 2. - 1.;
        vec4 mv = modelViewMatrix * vec4(0.,0.,0.,1.);
        mv.xy += position.xy * mix(.052, .037, squeeze);
        gl_Position = projectionMatrix * mv;
      }`,
      fragmentShader: `
      varying vec2 coord;
      uniform float squeeze;
      void main() {
        float d = length(coord);
        float halo = 1. - smoothstep(.02, 1., d);
        float ring = 1. - smoothstep(.015, .093, abs(d - .7));
        gl_FragColor = vec4(mix(vec3(.15,.9,1.), vec3(.85,1.,1.), ring),
          (halo * .48 + ring * .86) * smoothstep(.1,.88,squeeze));
        #include <colorspace_fragment>
      }`,
    }),
  )
  feedback.renderOrder = 5
  root.add(feedback)
  let previous = -1
  function update(tip, pinch, direction) {
    const p = T.MathUtils.clamp(pinch, 0, 1)
    if (previous !== p) {
      occluders.length = 0
      pose(parts, p)
      shade(body, occluders)
      previous = squeeze.value = p
    }
    root.position.copy(tip)
    root.quaternion.setFromUnitVectors(forward, direction)
    root.rotateZ(0.24)
  }
  update(v(0, 0, 0), 0, forward)
  return { root, update }
}
