import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from 'three'

type Point = [number, number]
type Contour = Point[] | ((a: number) => Point)
type Design = {
  id: string
  label: string
  contour: Contour
  width: number // half width
  depth: number
  top?: number
  eyes?: number
  puff?: number
}

// Each profile is drawn clockwise, starting above the face. The back of the
// sculpt is continuous with the front, so it also reads from behind in XR.
function mirror(...right: Point[]): Point[] {
  return [
    ...right,
    ...right
      .slice(1, -1)
      .reverse()
      .map(([x, y]): Point => [-x, y]),
  ]
}

function petals(count: number, height: number, pinch: number): Contour {
  return a => {
    const r = 1 + height * Math.cos(count * a) + pinch * Math.cos(2 * count * a)
    return [r * Math.sin(a), r * Math.cos(a)]
  }
}

function cushion(power: number): Contour {
  return a => {
    const x = Math.sin(a),
      y = Math.cos(a)
    const scale = (Math.abs(x) ** power + Math.abs(y) ** power) ** (-1 / power)
    return [scale * x, scale * y]
  }
}

// Identifiers match the public grok-bot-sdk shape vocabulary. All control
// points, proportions, colour grading and motion are original to this project.
const designs: Design[] = [
  { id: 'flower', label: '奶油花', width: 1.06, depth: 0.77, contour: petals(8, 0.115, -0.026) },
  { id: 'star', label: '小星星', width: 1.12, depth: 0.77, top: 1.08, contour: petals(5, 0.214, 0.019) },
  { id: 'squircle', label: '软糖方块', width: 1.04, depth: 0.83, puff: 0.36, contour: cushion(3.6) },
  {
    id: 'teardrop',
    label: '小水滴',
    width: 0.92,
    depth: 0.86,
    top: 1.12,
    eyes: 0.04,
    contour: [
      [0.13, 1.15],
      [0.32, 0.83],
      [0.79, 0.22],
      [0.94, -0.24],
      [0.78, -0.71],
      [0.38, -0.96],
      [-0.22, -0.99],
      [-0.75, -0.74],
      [-0.94, -0.24],
      [-0.78, 0.24],
      [-0.27, 0.77],
    ],
  },
  {
    id: 'leaf',
    label: '小嫩芽',
    width: 1.04,
    depth: 0.84,
    top: 0.72,
    eyes: 0.05,
    contour: mirror([0, 0.72], [0.6, 0.61], [0.97, 0.19], [1, -0.4], [0.72, -0.84], [0, -1]),
  },
  {
    id: 'cloud',
    label: '云朵',
    width: 1.18,
    depth: 0.77,
    top: 0.91,
    eyes: 0.09,
    contour: mirror(
      [0, 0.96],
      [0.42, 0.81],
      [0.66, 0.42],
      [1, 0.31],
      [1.21, -0.14],
      [1.06, -0.59],
      [0.73, -0.72],
      [0.48, -0.71],
      [0.26, -0.84],
      [0, -0.87],
    ),
  },
  {
    id: 'heart',
    label: '小心意',
    width: 1.1,
    depth: 0.77,
    eyes: 0.19,
    contour: mirror(
      [0, 0.63],
      [0.37, 0.95],
      [0.8, 0.9],
      [1.1, 0.53],
      [1.06, 0.04],
      [0.69, -0.46],
      [0.23, -0.9],
      [0, -1],
    ),
  },
  { id: 'blob', label: '糯米团', width: 1.01, depth: 0.97, puff: 0.1, contour: cushion(2.08) },
  { id: 'sparkle', label: '闪光', width: 1.07, depth: 0.74, contour: petals(4, 0.23, 0.05) },
  {
    id: 'pebble',
    label: '鹅卵石',
    width: 1.13,
    depth: 0.85,
    top: 0.88,
    eyes: 0.1,
    contour: [
      [0.32, 0.91],
      [0.88, 0.73],
      [1.12, 0.24],
      [0.97, -0.49],
      [0.41, -0.92],
      [-0.28, -0.96],
      [-0.97, -0.67],
      [-1.1, -0.1],
      [-0.72, 0.43],
    ],
  },
  {
    id: 'bean',
    label: '弯弯豆',
    width: 0.98,
    depth: 0.8,
    contour: [
      [0.34, 0.99],
      [0.84, 0.8],
      [0.93, 0.31],
      [0.69, -0.1],
      [0.85, -0.61],
      [0.61, -0.93],
      [0.14, -0.99],
      [-0.67, -0.67],
      [-0.97, -0.04],
      [-0.74, 0.61],
    ],
  },
  {
    id: 'egg',
    label: '布丁蛋',
    width: 0.87,
    depth: 0.85,
    eyes: 0.09,
    contour: mirror([0, 1], [0.4, 0.83], [0.75, 0.29], [0.84, -0.31], [0.59, -0.82], [0, -1]),
  },
  {
    id: 'tablet',
    label: '棉花枕',
    width: 1.18,
    depth: 0.69,
    puff: 0.35,
    top: 0.8,
    eyes: 0.05,
    contour: cushion(4.6),
  },
  {
    id: 'capsule',
    label: '胶囊',
    width: 0.78,
    depth: 0.76,
    puff: 0.17,
    top: 1.11,
    contour: mirror([0, 1], [0.47, 0.83], [0.72, 0.41], [0.72, -0.41], [0.47, -0.83], [0, -1]),
  },
  { id: 'cylinder', label: '圆鼓', width: 1, depth: 0.9, contour: cushion(6) },
  {
    id: 'hex',
    label: '蜂巢',
    width: 1.12,
    depth: 0.73,
    puff: 0.39,
    contour: mirror(
      [0, 1],
      [0.45, 0.99],
      [0.65, 0.86],
      [1.04, 0.19],
      [1.1, 0],
      [1.04, -0.19],
      [0.65, -0.86],
      [0.45, -0.99],
      [0, -1],
    ),
  },
  {
    id: 'gem',
    label: '宝石',
    width: 1.14,
    depth: 0.78,
    puff: 0.38,
    eyes: 0.23,
    contour: mirror([0, 1], [0.56, 0.99], [0.78, 0.87], [1.12, 0.47], [1.09, 0.22], [0.23, -0.85], [0, -1]),
  },
  {
    id: 'crystal',
    label: '水晶',
    width: 0.87,
    depth: 0.72,
    puff: 0.38,
    top: 1.1,
    contour: mirror(
      [0, 1],
      [0.22, 0.91],
      [0.78, 0.49],
      [0.85, 0.29],
      [0.85, -0.29],
      [0.78, -0.49],
      [0.22, -0.91],
      [0, -1],
    ),
  },
  {
    id: 'wedge',
    label: '饭团',
    width: 1.1,
    depth: 0.83,
    puff: 0.29,
    eyes: 0.06,
    contour: mirror([0, 1], [0.37, 0.82], [0.98, -0.19], [1.05, -0.71], [0.7, -0.97], [0, -1]),
  },
  {
    id: 'shield',
    label: '盾牌',
    width: 0.97,
    depth: 0.74,
    puff: 0.36,
    eyes: 0.21,
    contour: mirror([0, 1], [0.68, 0.85], [0.95, 0.67], [0.92, -0.12], [0.62, -0.65], [0, -1]),
  },
  {
    id: 'dome',
    label: '果冻',
    width: 1.13,
    depth: 0.95,
    top: 0.85,
    eyes: 0.06,
    contour: mirror([0, 0.8], [0.6, 0.64], [0.98, 0.22], [1.12, -0.51], [0.96, -0.84], [0, -0.92]),
  },
  {
    id: 'arch',
    label: '小拱门',
    width: 0.92,
    depth: 0.77,
    puff: 0.39,
    contour: mirror([0, 1], [0.59, 0.77], [0.9, 0.22], [0.9, -0.76], [0.69, -0.96], [0, -1]),
  },
  { id: 'square', label: '方糖', width: 1, depth: 0.87, puff: 0.43, contour: cushion(7) },
  { id: 'clover', label: '四叶草', width: 1.03, depth: 0.77, contour: petals(4, -0.198, -0.048) },
  {
    id: 'house',
    label: '小屋',
    width: 0.97,
    depth: 0.78,
    puff: 0.34,
    eyes: 0.095,
    contour: mirror([0, 1], [0.32, 0.85], [0.89, 0.38], [0.98, 0.09], [0.97, -0.72], [0.72, -0.97], [0, -1]),
  },
  {
    id: 'pumpkin',
    label: '南瓜',
    width: 1.09,
    depth: 0.92,
    top: 0.86,
    eyes: 0.074,
    contour: mirror([0, 0.68], [0.39, 0.84], [0.87, 0.7], [1.11, 0.19], [1.05, -0.54], [0.73, -0.93], [0, -1]),
  },
]

export const SHAPES = designs.map(({ id, label }) => ({ id, label })) as readonly { id: string; label: string }[]

const TAU = Math.PI * 2
const rows = 38,
  faceRadius = 0.89

function outline({ contour, top = 1, width }: Design, columns: number) {
  const path = Array.isArray(contour)
    ? new CatmullRomCurve3(
        contour.map(([x, y]) => new Vector3(x, y, 0)),
        true,
        'catmullrom',
        0.42,
      )
    : null
  const points = Array.from({ length: columns }, (_, i) => {
    const [x, y] =
      typeof contour === 'function' ? contour((TAU * i) / columns) : path!.getPointAt(i / columns).toArray()
    return { x, y }
  })
  const xx = points.map(p => p.x),
    yy = points.map(p => p.y)
  const left = Math.min(...xx),
    right = Math.max(...xx)
  const low = Math.min(...yy),
    high = Math.max(...yy)
  return points.map(p => {
    const x = width * ((2 * (p.x - left)) / (right - left) - 1)
    const y = (1 + top) * ((p.y - low) / (high - low)) - 1
    const k = faceRadius / Math.hypot(x, y)
    return { x, y, cx: k * x, cy: k * y }
  })
}

function shell(design: Design, pigment: Color) {
  const { depth, puff = 0.23, eyes = 0.16, id } = design
  const columns = id === 'flower' ? 96 : id === 'star' || id === 'pumpkin' ? 80 : 64
  const rim = outline(design, columns)
  const positions: number[] = [],
    colors: number[] = [],
    triangles: number[] = []
  const color = new Color()
  const shade = pigment.clone().offsetHSL(-0.016, 0.075, -0.155)
  const highlight = pigment.clone().lerp(new Color(0xfff8ed), 0.17)
  // Mixing red straight into a mint body in linear RGB goes brown. Give
  // cooler pigments a little extra reflected rose light on the cheeks.
  const cool = MathUtils.smoothstep(Math.max(pigment.g, pigment.b) - pigment.r, 0.03, 0.35)
  const mint = cool * MathUtils.smoothstep(pigment.g - pigment.b, 0, 0.24)
  const cheek = new Color(0xff859d).lerp(new Color(1.13 + 0.18 * mint, 0.315, 0.6 + 0.15 * mint), cool)
  const blush =
    (0.47 + 0.055 * cool + 0.11 * mint) * MathUtils.smoothstep(Math.max(pigment.r, pigment.g, pigment.b), 0, 0.075)

  function vertex(x: number, y: number, z: number, occlusion = 1) {
    positions.push(x, y, z)
    color.copy(pigment).lerp(y > 0 ? highlight : shade, Math.min(1, y * y * 0.96))
    if (z > 0 && Math.abs(y - eyes) < 0.58) {
      const dx = (Math.abs(x) - 0.463) / 0.124,
        dy = (y - eyes + 0.225) / 0.071
      color.lerp(cheek, blush * Math.exp(-dx * dx - dy * dy))
      // Local contact shading just beneath the inset glass eyes.
      const u = (Math.abs(x) - 0.282) / 0.119,
        v = (y - eyes + 0.03) / 0.213
      color.multiplyScalar(1 - 0.24 * Math.exp(-u * u - v * v))
    }
    colors.push(color.r * occlusion, color.g * occlusion, color.b * occlusion)
  }

  // The central dome is analytic so we can move eyes over it without a raycast.
  // As we approach the equator, smoothly loft that dome into the outer profile.
  vertex(0, 0, depth)
  for (let row = 1; row < rows; row++) {
    const angle = (row * Math.PI) / rows
    const r = Math.sin(angle),
      z = Math.cos(angle) * depth * (1 + puff * r * r)
    const mix = MathUtils.smoothstep(r, 0.54, 1)
    for (const point of rim) {
      const x = r * MathUtils.lerp(point.cx, point.x, mix)
      const y = r * MathUtils.lerp(point.cy, point.y, mix)
      if (id === 'pumpkin') {
        // Taper the grooves toward the stem, keeping the central dome smooth.
        const lobe = Math.cos(10 * Math.atan2(x, z))
        const flute = 1 + 0.078 * lobe * mix
        const shade = MathUtils.smoothstep(Math.hypot(x, z), 0.05, 0.56)
        vertex(x * flute, y, z * flute, 1 - (0.11 + 0.055 * mix) * (1 - lobe) * shade)
      } else if (id === 'cylinder') {
        // Project onto a solid of revolution with rounded top and bottom rims.
        const k = (Math.hypot(x, z / depth) ** 6 + y ** 6) ** (-1 / 6)
        vertex(x * k, y * k, z * k)
      } else {
        vertex(x, y, z)
      }
    }
  }
  const south = positions.length / 3
  vertex(0, 0, -depth)
  for (let i = 0; i < columns; i++) {
    const next = (i + 1) % columns
    triangles.push(0, 1 + next, 1 + i)
    for (let j = 1; j < south - columns; j += columns) {
      const a = j + i,
        b = j + next
      triangles.push(a, b, a + columns, b, b + columns, a + columns)
    }
    triangles.push(south - columns + i, south - columns + next, south)
  }
  const geometry = new BufferGeometry()
  geometry.setIndex(triangles)
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  const mesh = new Mesh(
    geometry,
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.43,
      metalness: 0,
      emissive: pigment,
      emissiveIntensity: 0.038,
    }),
  )
  mesh.name = id
  mesh.castShadow = true
  return mesh
}

function crown(id: string, pigment: Color) {
  const group = new Group()
  if (id === 'pumpkin') {
    group.position.y = 0.625
    const stem = new Mesh(new SphereGeometry(1, 12, 8), new MeshStandardMaterial({ color: 0x788b42 }))
    stem.scale.set(0.108, 0.265, 0.11)
    stem.position.y = 0.158
    stem.rotation.z = -0.31
    group.add(stem)
  } else if (id === 'leaf') {
    group.position.y = 0.65
    for (const side of [-1, 1]) {
      const sprout = new SphereGeometry(1, 16, 12)
      const attr = sprout.getAttribute('position')
      for (let i = 0; i < attr.count; i++) {
        const x = attr.getX(i),
          y = attr.getY(i),
          z = attr.getZ(i)
        attr.setXYZ(i, x * (1 - 0.36 * y * y), y, z + 0.6 * (x * x - y * y))
      }
      sprout.computeVertexNormals()
      const color = pigment.clone().lerp(new Color(side > 0 ? 0x46b86b : 0xbbef72), 0.81)
      const leaf = new Mesh(sprout, new MeshStandardMaterial({ color, roughness: 0.52 }))
      leaf.scale.set(0.159, side > 0 ? 0.33 : 0.28, 0.108)
      leaf.rotation.z = -0.88 * side
      leaf.rotation.x = 0.32 * side
      leaf.position.set(0.21 * side, side > 0 ? 0.205 : 0.155, 0)
      group.add(leaf)
    }
  }
  return group
}

export function sculpt(shape: string, color: string) {
  const design = designs.find(d => d.id === shape) ?? designs.find(d => d.id === 'blob')!
  const pigment = new Color(color)
  const { depth, puff = 0.23, eyes = 0.16 } = design
  const body = shell(design, pigment)
  const ornament = crown(design.id, pigment)
  const dark = pigment.r * 0.21 + pigment.g * 0.72 + pigment.b * 0.07 < 0.09

  function onFace(feature: Mesh, x: number, y: number) {
    if (design.id === 'cylinder') {
      const radius = (1 - y ** 6) ** (1 / 6)
      const h = Math.sqrt(radius ** 2 - x ** 2)
      feature.position.set(x, y, depth * h)
      feature.rotation.set(-Math.atan((depth * y ** 5) / (h * radius ** 4)), Math.atan((depth * x) / h), 0)
      return
    }
    const r2 = (x * x + y * y) / (faceRadius * faceRadius)
    const h = Math.sqrt(1 - r2)
    const slope = (depth * (1 - 2 * puff + 3 * puff * r2)) / (h * faceRadius * faceRadius)
    feature.position.set(x, y, depth * h * (1 + puff * r2))
    feature.rotation.set(-Math.atan(y * slope), Math.atan(x * slope), 0)
  }

  return { body, ornament, dark, eyes, onFace }
}
