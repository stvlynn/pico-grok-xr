// Photography set for offline demo captures only. Metres, Y up, desktop at y = 0.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const TAU = 2 * Math.PI
const W = 1.7,
  D = 0.98
const plant = [-0.693, -0.354],
  cup = [-0.664, -0.063],
  notebook = [0.692, -0.155]

function randomSequence(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

function paint(w, h, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d'), w, h)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function shade(ctx, x, y, rx, ry, opacity, angle = 0) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(rx, ry)
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  g.addColorStop(0, 'rgba(51,30,23,' + opacity + ')')
  g.addColorStop(0.54, 'rgba(58,34,29,' + opacity * 0.58 + ')')
  g.addColorStop(1, 'rgba(54,41,38,0)')
  ctx.fillStyle = g
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}

function gradient(ctx, w, h, colors, horizontal = false) {
  const g = ctx.createLinearGradient(0, 0, horizontal ? w : 0, horizontal ? 0 : h)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
}

function plaster() {
  return paint(2240, 1088, (ctx, w, h) => {
    gradient(ctx, w, h, ['#f1ede4', '#faf7ef', '#e9e1d6', '#c1b8ae', '#93857b'], true)
    gradient(ctx, w, h, ['#f7eddd40', '#fff5d822', '#48415107', '#2423353b'])
    // Wall coordinates in metres, y increasing upward.
    ctx.translate(3.5 * 320, 2.62 * 320)
    ctx.scale(320, -320)
    function rectangle(x, y, width, height, blur, alpha) {
      ctx.filter = 'blur(' + blur + 'px)'
      ctx.fillStyle = 'rgba(54,42,33,' + alpha + ')'
      ctx.fillRect(x, y, width, height)
    }
    rectangle(-2.45, -0.003, 2.21, 0.12, 12, 0.29)
    rectangle(-2.425, 0.046, 2.18, 0.054, 4, 0.28)
    rectangle(-0.375, 0.122, 0.051, 1.7, 9, 0.12)
    rectangle(-0.268, -0.72, 1.87, 0.834, 36, 0.56)
    rectangle(0.143, 0.395, 0.68, 0.8, 7, 0.25)
    rectangle(0.187, 0.354, 0.68, 0.81, 19, 0.14)
    rectangle(1.08, 0.025, 0.25, 0.245, 16, 0.17)
    rectangle(-3.5, -0.66, 7, 0.036, 9, 0.25)
    ctx.filter = 'none'
    const lamp = ctx.createRadialGradient(0.74, 0.31, 0.059, 0.74, 0.31, 0.54)
    lamp.addColorStop(0, '#ffda92c2')
    lamp.addColorStop(0.43, '#ffd5934f')
    lamp.addColorStop(1, '#ffda9900')
    ctx.fillStyle = lamp
    ctx.fillRect(0, -0.4, 1.38, 1.4)
  })
}

function veneer(seed, top = false) {
  const rand = randomSequence(seed)
  return paint(768, 512, (ctx, w, h) => {
    if (top) gradient(ctx, w, h, ['#c19b72', '#cda778', '#d4b28a', '#cb9a6e'])
    else gradient(ctx, w, h, ['#c5a380', '#9a795d'], true)
    for (let i = 0; i < 2200; i++) {
      ctx.fillStyle = rand() < 0.5 ? '#99593719' : '#ffefc31a'
      if (top) ctx.fillRect(rand() * w - 160, rand() * h, 10 + rand() * 310, rand() * 1.2)
      else ctx.fillRect(rand() * w, rand() * h - 190, rand() * 1.4, 34 + rand() * 360)
    }
    if (top) {
      ctx.scale(w / 1.68, h / 0.439)
      ctx.translate(0.84 - 0.57, 0.2195 + 1.487)
      for (const [x, r, depth] of [
        [-0.032, 0.16, 0.12],
        [0.725, 0.075, 0.065],
        [1.103, 0.109, 0.116],
      ]) {
        shade(ctx, x + 0.061, -1.451, r + 0.141, depth + 0.095, 0.34, 0.34)
        shade(ctx, x + 0.011, -1.474, r + 0.049, depth + 0.035, 0.58, 0.08)
        shade(ctx, x, -1.482, r, depth, 0.85)
      }
      ctx.fillStyle = '#6e5236'
      ctx.fillRect(-0.168, -1.571, 0.285, 0.173)
    } else {
      gradient(ctx, w, h, ['#62463047', '#66402a05', '#5c302500', '#58362812', '#37211229'])
      const rim = ctx.createLinearGradient(0, 0, 0, h * 0.1)
      rim.addColorStop(0, '#20130066')
      rim.addColorStop(0.31, '#20130022')
      rim.addColorStop(1, '#20130000')
      ctx.fillStyle = rim
      ctx.fillRect(0, 0, w, h * 0.1)
      const pos = seed === 1 ? 0.763 : 0.237
      shade(ctx, w * pos + 14, 67, 97, 14, 0.57, 0.012)
    }
  })
}

function glazeMap(terracotta = false) {
  const rand = randomSequence(39)
  return paint(768, 256, (ctx, w, h) => {
    if (terracotta) gradient(ctx, w, h, ['#845539', '#cb8662', '#dfa17a', '#c27855', '#ca825e', '#9b5f43'])
    else gradient(ctx, w, h, ['#9daca0', '#d6e1d2', '#fffdf2', '#d1ddd1', '#cbd7c7', '#aeb5a2'])
    for (let i = 0; i < 3100; i++) {
      ctx.fillStyle = rand() < 0.26 ? '#fffde754' : '#47301b48'
      const s = rand() ** 5
      ctx.beginPath()
      ctx.ellipse(rand() * w, rand() * h, 0.32 + s * 1.2, 0.37 + s * 1.06, 0, 0, TAU)
      ctx.fill()
    }
  })
}

function espresso() {
  const rand = randomSequence(51)
  return paint(256, 256, ctx => {
    const coffee = ctx.createRadialGradient(111, 132, 28, 128, 128, 127)
    for (const [k, c] of [
      [0, '#452716'],
      [0.47, '#58301c'],
      [0.77, '#935227'],
      [0.92, '#b2773d'],
      [1, '#562510'],
    ])
      coffee.addColorStop(k, c)
    ctx.fillStyle = coffee
    ctx.fillRect(0, 0, 256, 256)
    ctx.save()
    ctx.filter = 'blur(5px)'
    ctx.fillStyle = '#fff1d645'
    ctx.translate(49, 29)
    ctx.rotate(-0.42)
    for (const x of [-50, 2]) ctx.fillRect(x, 0, 47, 63)
    ctx.restore()
    for (let i = 0; i < 280; i++) {
      const a = rand() * TAU,
        r = 116 - rand() ** 5 * 26
      ctx.fillStyle = rand() > 0.46 ? '#f1c47a99' : '#7442229b'
      ctx.beginPath()
      ctx.arc(128 + Math.sin(a) * r, 128 + Math.cos(a) * r, 0.34 + rand() ** 6 * 3, 0, TAU)
      ctx.fill()
    }
  })
}

function journal() {
  const rand = randomSequence(72)
  return paint(332, 456, (ctx, w, h) => {
    gradient(ctx, w, h, ['#4d6b71', '#537277', '#466167', '#435b62'], true)
    for (let i = 0; i < h; i += 2) {
      ctx.fillStyle = rand() > 0.4 ? '#eee9ca11' : '#1d242821'
      ctx.fillRect(0, i, w, 1)
    }
    for (let i = 0; i < w; i += 2) {
      ctx.fillStyle = rand() > 0.4 ? '#eee9ca11' : '#1d242815'
      ctx.fillRect(i, 0, 1, h)
    }
    ctx.strokeStyle = '#30464761'
    ctx.lineWidth = 2
    ctx.strokeRect(17, -2, 3, h + 4)
    ctx.filter = 'blur(5px)'
    ctx.fillStyle = '#101a1f80'
    ctx.fillRect(273, 0, 18, h)
    ctx.translate(133, 241)
    ctx.rotate(-0.18)
    ctx.fillRect(-8, -161, 19, 330)
  })
}

// A filtered tambour pattern avoids shimmering sub-pixel gaps in camera moves.
function slats() {
  return paint(1024, 512, (ctx, w, h) => {
    const rand = randomSequence(573)
    for (let x = 0; x < w; x += 32) {
      const ramp = ctx.createLinearGradient(x, 0, x + 32, 0)
      for (const [offset, c] of [
        [0, '#744e33'],
        [0.14, '#865837'],
        [0.23, '#dbb48b'],
        [0.38, '#c49a71'],
        [0.78, '#b78860'],
        [0.92, '#9a6e49'],
        [1, '#744e33'],
      ])
        ramp.addColorStop(offset, c)
      ctx.fillStyle = ramp
      ctx.fillRect(x, 0, 32, h)
      ctx.fillStyle = 'rgba(87,48,33,' + rand() * 0.115 + ')'
      ctx.fillRect(x, 0, 32, h)
    }
    gradient(ctx, w, h, ['#2c170345', '#30251600', '#65422313', '#3f1c091b', '#3f251730'])
  })
}

function floor() {
  const rand = randomSequence(38)
  return paint(1280, 650, (ctx, w, h) => {
    gradient(ctx, w, h, ['#98734f', '#bc946d', '#b38d66', '#9a795e'], true)
    for (let x = 0; x < w; x += 47) {
      ctx.fillStyle = 'rgba(109,72,42,' + rand() * 0.18 + ')'
      ctx.fillRect(x, 0, 46, h)
      ctx.fillStyle = '#7e533743'
      ctx.fillRect(x + 46, 0, 1, h)
    }
    gradient(ctx, w, h, ['#21172255', '#41323608', '#5b3b3c06', '#352b290d'])
    shade(ctx, w * 0.58, h * 0.13, 304, 120, 0.6)
    shade(ctx, w * 0.51, h * 0.66, 340, 252, 0.53)
  })
}

// Slightly cupped leaves with a central vein and raised branching ribs.
function foliage(parent, cx, cz, random, line) {
  const leaves = []
  line([cx, 0.128, cz], [cx + 0.012, 0.352, cz - 0.008], 0.0031, 0x658046)
  for (let i = 0; i < 20; i++) {
    const a = i * 2.39996,
      y = 0.173 + 0.0081 * i
    const reach = 0.106 + random() * 0.012 - 0.037 * (i / 20) ** 5
    const start = 0.011 + random() * 0.021
    const baseX = cx + 0.006 + Math.cos(a) * start,
      baseZ = cz + Math.sin(a) * start
    const length = reach - start
    const radius = (0.028 + random() * 0.014) * (1 - (0.28 * i) / 20)
    const rise = random() * 0.035 + 0.049 * (i / 20) ** 2
    const curl = 0.02 + 0.045 * random()
    const roll = (random() - 0.5) * 1.35
    line([cx + 0.012 * (i / 20), y - 0.026, cz - (0.008 * i) / 20], [baseX, y, baseZ], 0.00166, 0x7d9847)
    const geo = new T.PlaneGeometry(1, 1, 8, 16)
    const { position } = geo.attributes
    const colors = []
    const base = new T.Color([0x568341, 0x759b48, 0x42794a, 0x438448, 0x668e3e][i % 5])
    for (let j = 0; j < position.count; j++) {
      const u = position.getX(j) * 2,
        v = position.getY(j) + 0.5
      const profile = Math.max(0.008, Math.sin(v * Math.PI)) ** 0.7 * (1.12 - v * 0.21)
      const x = u * radius * profile
      const z = v * length
      const rib = 0.001 * Math.sin((v - Math.abs(u) * 0.17) * TAU * 5)
      const h = rise * v + curl * (2.9 * v - 3.41 * v * v) + Math.abs(x) * 0.275 + rib
      position.setXYZ(
        j,
        baseX + Math.cos(a) * z - Math.sin(a) * x * Math.cos(roll),
        y + h + x * Math.sin(roll),
        baseZ + Math.sin(a) * z + Math.cos(a) * x * Math.cos(roll),
      )
      const c = base.clone().multiplyScalar(0.7 + 0.42 * v + 0.11 * random() + 0.17 * (1 - Math.abs(u)))
      if (u === 0) c.lerp(new T.Color(0xb7cd7a), 0.23)
      colors.push(...c.toArray())
    }
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geo.computeVertexNormals()
    leaves.push(geo)
  }
  const material = new T.MeshPhongMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    specular: 0x21301b,
    shininess: 28,
  })
  parent.add(new T.Mesh(mergeGeometries(leaves), material))
}

// A sawn oak top. Longitudinal pores, growth rings and diffuse light are
// baked once, including soft window bars and the props' contact shadows.
function oak() {
  const random = randomSequence(481)
  return paint(2304, 1328, (ctx, w, h) => {
    const data = ctx.createImageData(w, h)
    const grain = Float32Array.from({ length: h * 5 }, () => (random() - 0.5) * 9)
    const rows = [0, 169, 366, 552, 764, 939, 1152, h]
    for (let j = 1; j < rows.length; j++) {
      const origin = random() * w,
        center = rows[j - 1] + (random() - 0.15) * 210
      const strength = random() * 0.8,
        plank = random() * 10 - 5
      for (let y = rows[j - 1]; y < rows[j]; y++) {
        const dy = y - center
        for (let x = 0; x < w; x++) {
          const dx = x - origin
          const wave = Math.sin(0.003 * x + 0.015 * y) * 2.7 + Math.sin(0.012 * x + 0.032 * y) * 0.57
          const rings = Math.sqrt(dy * dy + dx * dx * 0.003) + wave
          const band = Math.sin(0.477 * rings + 0.57 * Math.sin(0.123 * rings))
          const line = y + wave + strength * (rings - Math.abs(dy))
          const pore = grain[Math.floor(line * 3 + 128)]
          const fiber = pore * (0.38 + 0.42 * random()) + (random() - 0.5) * 8
          const light = 12 - (x / w) * 15 - (4 * y) / h
          const seam = y === rows[j - 1] ? -14 : 0
          const tint = plank + light + seam + fiber - 11 * Math.max(0, band) ** 10 + band * 2.7
          const idx = 4 * (x + y * w)
          data.data[idx] = 224 + tint * 0.78
          data.data[idx + 1] = 193 + tint
          data.data[idx + 2] = 151 + tint * 1.19
          data.data[idx + 3] = 255
        }
      }
    }
    ctx.putImageData(data, 0, 0)
    for (let i = 0; i < 27000; i++) {
      const x = random() * w,
        y = random() * h
      ctx.fillStyle = random() < 0.32 ? '#fff7de30' : '#70391320'
      ctx.fillRect(x, y, 1 + random() ** 3 * 27, 0.42 + random() * 0.72)
    }
    const g = ctx.createLinearGradient(w * 0.1, h * 0.79, w * 0.39, -0.17 * h)
    for (const [offset, color] of [
      [0, '#4e536017'],
      [0.13, '#47445417'],
      [0.24, '#fff9dc2b'],
      [0.46, '#fff9dc38'],
      [0.5, '#64616d11'],
      [0.54, '#fff9dc32'],
      [0.79, '#fff9dc29'],
      [0.88, '#65647a14'],
      [1, '#5d566522'],
    ])
      g.addColorStop(offset, color)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
    ctx.scale(w / W, h / D)
    ctx.translate(W / 2, D / 2)
    for (const [x, z] of [plant, cup]) {
      const r = x === plant[0] ? 0.089 : 0.072
      shade(ctx, x + 0.07, z + 0.039, r * 2.22, r * 1.19, 0.24, 0.51)
      shade(ctx, x + 0.01, z + 0.005, r * 1.27, r * 1.15, 0.53)
      shade(ctx, x, z, r * 1.07, r * 1.04, 0.68)
    }
    for (let i = 0; i < 26; i++) {
      const a = random() * TAU
      shade(
        ctx,
        plant[0] + 0.195 + Math.cos(a) * random() * 0.149,
        plant[1] + 0.081 + Math.sin(a) * random() * 0.123,
        0.08,
        0.037,
        0.064,
        a,
      )
    }
    ctx.save()
    ctx.translate(...notebook)
    ctx.rotate(0.17)
    ctx.shadowColor = '#39211799'
    ctx.shadowOffsetX = 12
    ctx.shadowOffsetY = 8
    ctx.shadowBlur = 17
    ctx.fillStyle = '#715441'
    ctx.fillRect(-0.082, -0.112, 0.164, 0.224)
    ctx.restore()
  })
}

function view() {
  const rand = randomSequence(736)
  return paint(640, 512, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#d8efff')
    sky.addColorStop(0.58, '#f9fcf5')
    sky.addColorStop(1, '#d5e3c9')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    ctx.filter = 'blur(10px)'
    const greens = ['#bad4b0', '#d7e6bf', '#a6c3a7', '#eaf2c8', '#c2dcca', '#f6fce4']
    for (let i = 0; i < 260; i++) {
      const x = rand() * w
      ctx.fillStyle = greens[Math.floor(rand() * greens.length)]
      ctx.beginPath()
      ctx.arc(x, h * (0.68 + rand() * 0.46 - 0.31 * Math.cos(x * 0.012)), 5 + rand() * 34, 0, TAU)
      ctx.fill()
    }
  })
}

function print() {
  return paint(432, 540, (ctx, w, h) => {
    ctx.fillStyle = '#f4e9d6'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#e2a377'
    ctx.beginPath()
    ctx.arc(285, 193, 73, 0, TAU)
    ctx.fill()
    for (const [offset, color] of [
      [278, '#b5c4b5'],
      [341, '#78978d'],
      [411, '#527068'],
    ]) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(0, h)
      for (let x = 0; x <= w; x++)
        ctx.lineTo(x, offset + 41 * Math.sin(x * 0.012 + offset * 0.04) + 14 * Math.cos(x * 0.02))
      ctx.lineTo(w, h)
      ctx.fill()
    }
  })
}

export function createRoom() {
  const room = new T.Scene()
  const random = randomSequence(1659)
  room.background = new T.Color(0xf1e9da)
  room.add(new T.HemisphereLight(0xfff9f1, 0xe5ccaf, 1.97))
  const sun = new T.DirectionalLight(0xfff4dc, 2.09)
  sun.position.set(-2.7, 3.8, -1.08)
  const fill = new T.DirectionalLight(0xe0ecff, 0.74)
  fill.position.set(0.8, 2.1, 2.5)
  room.add(sun, fill)
  const flat = new T.MeshLambertMaterial({ vertexColors: true })
  const parts = []
  // Bake all static diffuse furniture and accessories into one vertex-coloured draw.
  function place(geometry, color, x, y, z, yaw = 0, parent = room) {
    const material = color?.isMaterial ? color : flat
    const mesh = new T.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.rotation.y = yaw
    parent.add(mesh)
    if (material === flat) parts.push([mesh, new T.Color(color)])
    return mesh
  }
  function box(w, h, d, color, x, y, z, r = 0, yaw = 0, parent = room) {
    const geo = r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d)
    return place(geo, color, x, y, z, yaw, parent)
  }
  function cylinder(rt, rb, h, color, x, y, z, parent = room) {
    return place(new T.CylinderGeometry(rt, rb, h, 48), color, x, y, z, 0, parent)
  }
  function vessel(x, z, base, profile, color, parent = room) {
    const curve = profile.map(([r, h]) => new T.Vector2(r, h))
    const height = Math.max(...profile.map(([, h]) => h))
    const geo = new T.LatheGeometry(height > 0.2 ? new T.SplineCurve(curve).getPoints(42) : curve, 48)
    for (let i = 0; i < geo.attributes.position.count; i++)
      geo.attributes.uv.setY(i, geo.attributes.position.getY(i) / height)
    return place(geo, color, x, base, z, 0, parent)
  }
  function line(a, b, r, color, parent = room) {
    const start = new T.Vector3(...a),
      end = new T.Vector3(...b)
    const mid = start.clone().lerp(end, 0.5)
    const rod = place(
      new T.CylinderGeometry(r, r, start.distanceTo(end), 7),
      color,
      mid.x,
      mid.y,
      mid.z,
      0,
      parent,
    )
    rod.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), end.sub(start).normalize())
    return rod
  }
  function wallCard(w, h, x, y, z, map) {
    place(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map }), x, y, z)
  }
  function surface(w, h, x, y, z, map, parent = room) {
    place(new T.PlaneGeometry(w, h).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map }), x, y, z, 0, parent)
  }

  const tableGeo = new RoundedBoxGeometry(W, 0.055, D, 3, 0.009)
  const { position, normal, uv } = tableGeo.attributes
  const shades = []
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, 0.5 + position.getX(i) / W, 0.5 - position.getZ(i) / D)
    const f = 0.64 + 0.36 * normal.getY(i)
    shades.push(f, f, f)
  }
  tableGeo.setAttribute('color', new T.Float32BufferAttribute(shades, 3))
  place(tableGeo, new T.MeshBasicMaterial({ map: oak(), vertexColors: true }), 0, -0.0275, 0)
  for (const x of [-0.75, 0.75])
    for (const z of [-0.4, 0.4]) box(0.056, 0.69, 0.056, 0xb58456, x, -0.395, z, 0.004)

  // Shell, window and sliding sideboard.
  surface(7, 3.6, 0, -0.743, -0.09, floor())
  wallCard(7, 3.4, 0, 0.92, -1.89, plaster())
  box(7, 0.1, 0.019, 0xe3d5c4, 0, -0.69, -1.881)
  wallCard(2.04, 1.72, -1.39, 0.984, -1.885, view())
  const trim = 0xfffdf4
  for (const x of [-2.41, -1.39, -0.37]) box(0.046, 1.78, 0.07, trim, x, 0.984, -1.845, 0.003)
  for (const y of [0.12, 0.92, 1.85]) box(2.08, 0.051, 0.076, trim, -1.39, y, -1.843, 0.003)
  box(2.21, 0.063, 0.23, 0xf1ebe2, -1.39, 0.079, -1.789, 0.009)
  const oakTone = 0xc28f62
  box(1.65, 0.68, 0.405, oakTone, 0.57, -0.318, -1.49, 0.009)
  box(1.68, 0.043, 0.439, 0xd1a77c, 0.57, 0.044, -1.487, 0.006)
  surface(1.671, 0.43, 0.57, 0.0657, -1.487, veneer(4, true))
  for (let i = 0; i < 3; i++) {
    const x = 0.022 + i * 0.548
    box(0.535, 0.632, 0.021, 0xe4c19b, x, -0.318, -1.277, 0.004)
    if (i === 1) {
      wallCard(0.53, 0.628, x, -0.318, -1.266, slats())
    } else {
      box(0.077, 0.011, 0.022, 0x826042, x + 0.14 * (1 - i), -0.075, -1.256, 0.004)
      wallCard(0.53, 0.628, x, -0.318, -1.266, veneer(i + 1))
    }
  }
  for (const x of [-0.177, 1.317]) box(0.065, 0.1, 0.33, 0x92704c, x, -0.696, -1.49, 0.004)
  box(0.68, 0.81, 0.035, 0x9e734c, 0.454, 0.802, -1.86, 0.004)
  box(0.653, 0.783, 0.006, 0xfffaf1, 0.454, 0.802, -1.84)
  wallCard(0.535, 0.668, 0.454, 0.802, -1.835, print())
  for (let i = 0; i < 3; i++) {
    const h = 0.069 + i * 0.032,
      w = 0.29 - i * 0.016
    const c = [0x6a8379, 0xd0af77, 0x984e30][i]
    for (const d of [0, 0.028]) box(w, 0.004, 0.182, c, -0.032, h + d, -1.482, 0.001, 0.07 * i)
    box(w - 0.01, 0.025, 0.176, 0xffedce, -0.032, h + 0.014, -1.482, 0.002, 0.07 * i)
    box(w, 0.029, 0.008, c, -0.032 + 0.006 * i, h + 0.013, -1.394, 0.003, 0.07 * i)
  }
  vessel(
    1.103,
    -1.48,
    0.066,
    [
      [0, 0],
      [0.065, 0],
      [0.086, 0.004],
      [0.109, 0.024],
      [0.12, 0.087],
      [0.113, 0.138],
      [0.064, 0.204],
      [0.041, 0.222],
      [0.04, 0.255],
      [0.032, 0.256],
      [0.031, 0.23],
    ],
    0xf6e5cb,
  )
  cylinder(0.031, 0.031, 0.002, 0x836d56, 1.103, 0.298, -1.48)
  cylinder(0.042, 0.055, 0.115, 0x9e7246, 0.725, 0.123, -1.482)
  cylinder(0.063, 0.066, 0.009, 0x785433, 0.725, 0.071, -1.482)
  const shadeLinen = paint(512, 160, (ctx, w, h) => {
    gradient(ctx, w, h, ['#e2c89a', '#ffefc2', '#fff4d5', '#ffe5a8', '#d5ac79'])
    for (let i = 0; i < w; i += 3) {
      ctx.fillStyle = i % 2 === 0 ? '#a6887054' : '#fffff167'
      ctx.fillRect(i, 0, 1, h)
    }
  })
  place(
    new T.CylinderGeometry(0.112, 0.171, 0.195, 48, 1, true),
    new T.MeshBasicMaterial({ map: shadeLinen, side: T.DoubleSide }),
    0.725,
    0.277,
    -1.482,
  )

  // Coffee and its cork coaster.
  const [mx, mz] = cup
  cylinder(0.078, 0.077, 0.008, 0xb0855d, mx, 0.004, mz)
  const cork = paint(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#b27b51'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 18000; i++) {
      ctx.fillStyle = random() > 0.5 ? '#f3d59669' : '#5328126d'
      ctx.fillRect(random() * w, random() * h, 1 + random() * 2, 1.7)
    }
    shade(ctx, 137, 138, 128, 115, 0.81)
    shade(ctx, 129, 128, 99, 109, 0.83)
  })
  place(
    new T.CircleGeometry(0.0778, 48).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map: cork }),
    mx,
    0.0082,
    mz,
  )
  const glaze = new T.MeshPhongMaterial({ map: glazeMap(), specular: 0x7c6b55, shininess: 38 })
  vessel(
    mx,
    mz,
    0.008,
    [
      [0, 0],
      [0.04, 0],
      [0.048, 0.005],
      [0.054, 0.018],
      [0.055, 0.092],
      [0.054, 0.097],
      [0.051, 0.098],
      [0.049, 0.096],
      [0.048, 0.021],
      [0, 0.014],
    ],
    glaze,
  )
  const handle = place(new T.TorusGeometry(0.031, 0.007, 12, 32, Math.PI), glaze, mx - 0.041, 0.059, mz + 0.026)
  handle.rotation.set(0, 0.56, Math.PI / 2, 'YXZ')
  cylinder(0.0488, 0.0488, 0.002, 0x663a22, mx, 0.093, mz)
  place(
    new T.CircleGeometry(0.0488, 48).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map: espresso() }),
    mx,
    0.0945,
    mz,
  )
  place(new T.TorusGeometry(0.047, 0.00145, 6, 48), 0xcb884a, mx, 0.094, mz).rotation.x = Math.PI / 2

  // Notebook, ribbon and sharpened graphite pencil.
  const book = new T.Group()
  book.position.set(notebook[0], 0, notebook[1])
  book.rotation.y = -0.17
  room.add(book)
  const cover = 0x536f76
  for (const y of [0.002, 0.023]) box(0.166, 0.004, 0.228, cover, 0, y, 0, 0.002, 0, book)
  surface(0.163, 0.226, 0, 0.0251, 0, journal(), book)
  box(0.158, 0.018, 0.22, 0xffefd1, 0, 0.012, 0, 0.002, 0, book)
  for (let i = 0; i < 5; i++) box(0.155, 0.0004, 0.0005, 0xba9971, 0, 0.006 + 0.003 * i, 0.11, 0, 0, book)
  box(0.008, 0.022, 0.224, cover, -0.079, 0.012, 0, 0.003, 0, book)
  box(0.008, 0.0012, 0.229, 0x344853, 0.056, 0.026, 0, 0.0004, 0, book)
  box(0.01, 0.001, 0.047, 0xd89b56, 0.037, 0.012, 0.105, 0, 0, book)
  const pencil = new T.Group()
  pencil.rotation.y = 0.18
  pencil.position.set(-0.02, 0.03, 0.006)
  book.add(pencil)
  line([0, 0, -0.081], [0, 0, 0.069], 0.0044, 0xe6ad4e, pencil)
  line([0, 0, 0.068], [0, 0, 0.079], 0.00465, 0xb7b9ba, pencil)
  line([0, 0, 0.079], [0, 0, 0.085], 0.00429, 0xdd9580, pencil)
  cylinder(0.0045, 0.00045, 0.015, 0xeac499, 0, 0, -0.088, pencil).rotation.x = Math.PI / 2
  line([0, 0, -0.096], [0, 0, -0.093], 0.00079, 0x383839, pencil)

  const [px, pz] = plant
  cylinder(0.088, 0.084, 0.013, 0xbe7956, px, 0.0065, pz)
  vessel(
    px,
    pz,
    0.012,
    [
      [0, 0],
      [0.061, 0],
      [0.063, 0.008],
      [0.081, 0.117],
      [0.084, 0.12],
      [0.084, 0.13],
      [0.08, 0.134],
      [0.075, 0.134],
      [0.073, 0.118],
      [0.055, 0.02],
    ],
    new T.MeshLambertMaterial({ map: glazeMap(true) }),
  )
  cylinder(0.074, 0.071, 0.01, 0x4f3727, px, 0.124, pz)
  foliage(room, px, pz, random, line)

  room.updateMatrixWorld(true)
  const geometries = []
  for (const [mesh, color] of parts) {
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
    geometry.applyMatrix4(mesh.matrixWorld)
    geometry.deleteAttribute('uv')
    const data = new Float32Array(geometry.attributes.position.count * 3)
    for (let i = 0; i < data.length; i += 3) color.toArray(data, i)
    geometry.setAttribute('color', new T.BufferAttribute(data, 3))
    geometries.push(geometry)
    mesh.removeFromParent()
  }
  room.add(new T.Mesh(mergeGeometries(geometries), flat))
  return room
}
