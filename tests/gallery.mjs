// Run `node tests/gallery.mjs` after npm ci and installing the Playwright browser.
// The real avatar and studio light modules are bundled in memory. No app server,
// external fonts, account, headset, microphone or network access is needed.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { build } from 'vite'
import { launch } from './preview.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const entry = resolve(root, 'gallery-entry.js')
const png = resolve(root, 'docs/avatars.png')
const logo = await readFile(resolve(root, 'public/mochi.svg'), 'utf8')
const result = await build({
  root,
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'mochi-gallery',
      resolveId: id => (id === entry ? entry : null),
      load: id =>
        id === entry
          ? `
        import * as T from 'three'
        import { createAvatar, SHAPES } from './src/avatar.ts'
        import { lighting } from './src/environment.ts'
        window.gallery = { T, createAvatar, SHAPES, lighting }
      `
          : null,
    },
  ],
  build: {
    write: false,
    target: 'es2022',
    rollupOptions: { input: entry, output: { format: 'iife' } },
  },
})

const browser = await launch()
try {
  const page = await browser.newPage({
    viewport: { width: 1536, height: 1110 },
    deviceScaleFactor: 2,
    locale: 'zh-CN',
    offline: true,
  })
  await page.setContent(`<!doctype html>
    <html lang="zh-CN">
    <meta charset="utf-8">
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        height: 100vh;
        overflow: hidden;
        color: #192846;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
        background:
          radial-gradient(ellipse 47% 43% at 0% 0%, #d8ecffc9, transparent),
          radial-gradient(ellipse 45% 57% at 100% 12%, #ece1ffad, transparent),
          radial-gradient(ellipse 60% 60% at 50% 42%, #fffdf7, transparent),
          radial-gradient(ellipse 48% 50% at 0% 100%, #dcf5fcca, transparent),
          radial-gradient(ellipse 60% 48% at 100% 100%, #ffe9db8f, transparent),
          #f4f8ff;
      }
      header {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        padding: 0 73px;
        height: 143px;
      }
      .brand, .swatches { display: flex; align-items: center; }
      .brand { gap: 9px; font-size: 34px; font-weight: 800; letter-spacing: -1.6px; }
      .brand svg { width: 53px; height: 53px; }
      .brand small {
        display: block;
        font-size: 16px;
        font-weight: 600;
        letter-spacing: .2px;
        color: #596787;
      }
      h1 { font-size: 46px; font-weight: 780; letter-spacing: 2.5px; text-align: center; line-height: 1.14; }
      h1 small {
        display: block;
        margin-top: 12px;
        font-size: 19px;
        font-weight: 570;
        color: #627295;
        letter-spacing: 1.2px;
      }
      .swatches { justify-self: end; padding-left: 10px; }
      .swatches i {
        display: block;
        width: 29px;
        height: 29px;
        border-radius: 50%;
        margin-left: -7px;
        border: 2.5px solid #fbfcff;
      }
      .row { display: flex; justify-content: center; }
      figure { width: 208px; height: 234px; position: relative; text-align: center; }
      canvas { width: 198px; height: 198px; position: relative; }
      figcaption {
        position: absolute;
        width: 100%;
        top: 182px;
        color: #2a3a57;
        font-size: 24px;
        letter-spacing: 1.2px;
        font-weight: 610;
      }
      figure::before {
        content: "";
        position: absolute;
        left: 50%;
        top: 167px;
        transform: translate(-50%,-50%);
        width: var(--shadow);
        height: 31px;
        background:
          radial-gradient(ellipse 29% 22% at 50% 48%, #212f582d, transparent 100%),
          radial-gradient(ellipse closest-side, #40547826, transparent 100%);
      }
    </style>
    <header>
      <div class="brand">${logo}<span>Mochi<small>Grok Bot XR</small></span></div>
      <h1>桌面伙伴图鉴<small></small></h1>
      <div class="swatches"></div>
    </header>
    <main></main>
    </html>`)
  await page.addScriptTag({ content: result.output[0].code })
  const count = await page.evaluate(async () => {
    const { T, SHAPES, createAvatar, lighting } = window.gallery
    const palette = [
      '#FFCB43',
      '#66B9FF',
      '#FF806F',
      '#B295FF',
      '#5CD7A7',
      '#FFA34B',
      '#F797C3',
      '#69D9E5',
      '#E6EE77',
      '#B3C3D9',
    ]
    // Colour, expression, yaw, roll. The poses use the standard runtime states.
    const poses = {
      flower: [0, 'idle', 0.12, -0.04],
      star: [3, 'happy', 0.07, 0.12],
      squircle: [2, 'hover', 0.17, 0.01],
      teardrop: [1, 'idle', -0.1, -0.05],
      leaf: [4, 'hover', -0.12, 0.04],
      cloud: [9, 'sleep', -0.06, 0.01],
      heart: [6, 'idle', 0.12, -0.05],
      blob: [7, 'thinking', 0.1, 0.01],
      sparkle: [8, 'idle', 0.02, 0.075],
      pebble: [3, 'idle', -0.08, 0.01],
      bean: [4, 'idle', -0.04, 0.01],
      egg: [5, 'happy', -0.09, -0.08],
      tablet: [1, 'idle', -0.23, -0.025],
      capsule: [5, 'hover', 0.17, 0.055],
      cylinder: [4, 'idle', 0.13, 0.01],
      hex: [1, 'idle', 0.05, 0.01],
      gem: [6, 'happy', -0.09, 0.04],
      crystal: [7, 'thinking', -0.12, 0.01],
      wedge: [0, 'idle', -0.15, 0.02],
      shield: [3, 'idle', 0.11, 0.04],
      dome: [2, 'happy', -0.12, 0.02],
      arch: [8, 'speaking', 0.13, -0.01],
      square: [9, 'hover', -0.12, -0.07],
      clover: [4, 'idle', -0.01, -0.04],
      house: [1, 'idle', -0.12, -0.05],
      pumpkin: [5, 'idle', -0.12, -0.03],
    }
    const rows = [6, 7, 6, 7]
    if (rows.reduce((a, b) => a + b) !== SHAPES.length) throw Error('请为新增伙伴调整图鉴行数')
    document.querySelector('h1 small').textContent = SHAPES.length + ' 种造型  ·  ' + palette.length + ' 种配色'
    for (const i of [2, 5, 0, 8, 4, 7, 1, 3, 6, 9]) {
      const chip = document.createElement('i')
      chip.style.background = palette[i]
      document.querySelector('.swatches').append(chip)
    }
    const scene = new T.Scene()
    const rig = new T.Group()
    rig.rotation.x = 0.39
    lighting(rig)
    scene.add(rig)
    const camera = new T.OrthographicCamera(-99, 99, 99, -99, 0.1, 1200)
    camera.position.z = 500
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
    renderer.setSize(792, 792)
    renderer.setClearColor(0, 0)
    let index = 0
    for (const width of rows) {
      const row = document.createElement('div')
      row.className = 'row'
      document.querySelector('main').append(row)
      for (let k = 0; k < width; k++) {
        const { id, label } = SHAPES[index++]
        if (!poses[id]) throw Error('请为' + label + '选择颜色和表情')
        const [color, mood, yaw, roll] = poses[id]
        const seed = [...id].reduce((s, ch) => (Math.imul(s, 31) + ch.charCodeAt(0)) >>> 0, 17)
        const toy = createAvatar(id, palette[color], seed)
        toy.root.rotation.set(0.18, yaw, roll)
        const state = { mood, gazeX: 0.15 * Math.sign(yaw), gazeY: 0, speed: 0, impact: 0 }
        for (let frame = 0; frame < 52; frame++) toy.update(1 / 72, state)
        const box = new T.Box3().setFromObject(toy.root, true)
        const size = box.getSize(new T.Vector3())
        const factor = Math.min(151 / size.y, 168 / size.x, 149 / Math.sqrt(size.x * size.y))
        toy.root.scale.setScalar(factor)
        toy.root.position.set((-factor * (box.min.x + box.max.x)) / 2, -67 - factor * box.min.y, 0)
        scene.add(toy.root)
        renderer.render(scene, camera)
        const item = document.createElement('figure')
        item.style.setProperty('--shadow', Math.round(size.x * factor) + 'px')
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 396
        const context = canvas.getContext('2d')
        context.imageSmoothingQuality = 'high'
        context.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height)
        if (!context.getImageData(198, 198, 1, 1).data[3]) throw Error(label + '渲染失败')
        const caption = document.createElement('figcaption')
        caption.textContent = label
        item.append(canvas, caption)
        row.append(item)
        scene.remove(toy.root)
        toy.dispose()
      }
    }
    renderer.dispose()
    await document.fonts.ready
    return index
  })
  await page.screenshot({ path: png, animations: 'disabled' })
  console.log('已渲染 ' + count + ' 个伙伴到 ' + png)
} finally {
  await browser.close()
}
