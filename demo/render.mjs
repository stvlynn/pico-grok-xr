// Offline PICO demonstration. This entry and its room are never imported by the product.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { build } from 'vite'
import { launch } from '../tests/preview.mjs'
const root = fileURLToPath(new URL('..', import.meta.url))
const check = process.argv.includes('--check'),
  proofs = process.argv.includes('--proofs')
const out = join(root, check || proofs ? 'artifacts/proofs' : 'docs/media')
await mkdir(out, { recursive: true })
const width = check ? 640 : proofs ? 960 : 1920,
  height = (width * 9) / 16,
  hz = 30
const shots = new Map(
  [
    [1.2, 'table'],
    [4.97, 'calibration'],
    [8.8, 'pickup'],
    [14.6, 'point'],
    [16.3, 'listening'],
    [20.07, 'review'],
    [22.8, 'subtitles'],
    [29.9, 'customize'],
  ].map(([s, k]) => [Math.round(s * hz), k]),
)
const times = [
  0, 1.2, 3.66, 4.97, 5.44, 6.25, 7.45, 7.9, 8.8, 9.7, 10.4, 11.15, 12.15, 13.25, 14.6, 15.43, 16.3, 18.1, 19.57,
  20.07, 22.8, 24.22, 25.5, 26.29, 28.21, 29.9, 30.62, 31.12, 32.65, 33.57, 35.83,
].map(t => Math.round(t * hz))
const bundle = await build({
  root,
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    write: false,
    target: 'es2022',
    minify: false,
    rollupOptions: {
      input: join(root, 'demo/sequence.js'),
      output: { format: 'iife' },
    },
  },
})
const logo = await readFile(join(root, 'public/mochi.svg'), 'utf8')
const browser = await launch(
  process.platform === 'darwin' && process.env.DEMO_METAL !== '0' ? ['--use-angle=metal', '--enable-gpu'] : [],
)
let enc
try {
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block', locale: 'zh-CN' })
  let failure
  page.on('pageerror', e => {
    failure = e
    console.error(e)
  })
  page.on('console', msg => {
    if (msg.type() === 'error') console.error(msg.text().slice(0, 400))
  })
  const local = 'http://127.0.0.1:5173/demo'
  await page.route('**/*', r =>
    r.request().url() === local
      ? r.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body style="margin:0"></body></html>',
        })
      : r.abort(),
  )
  await page.goto(local)
  await page.addScriptTag({ content: bundle.output[0].code })
  const total = await page.evaluate(
    async config => {
      await window.setup(config)
      return window.shoot.total
    },
    { width, height, hz, logo, shots: [...shots.keys()] },
  )
  if (failure) throw failure
  console.log(
    await page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2')
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'WebGL2'
    }),
  )
  console.log(width + '×' + height, 'at ' + hz + ' fps, ' + total + ' frames')
  let finish
  if (!check && !proofs) {
    enc = spawn(
      'ffmpeg',
      [
        '-nostdin',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'image2pipe',
        '-framerate',
        String(hz),
        '-vcodec',
        'mjpeg',
        '-i',
        'pipe:0',
        '-an',
        '-vf',
        'scale=in_range=full:out_range=limited:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p',
        '-c:v',
        'libx264',
        '-profile:v',
        'high',
        '-crf',
        '17',
        '-maxrate',
        '7M',
        '-bufsize',
        '14M',
        '-preset',
        'medium',
        '-threads',
        '4',
        '-pix_fmt',
        'yuv420p',
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-movflags',
        '+faststart',
        '-metadata',
        'title=Mochi • PICO WebXR | Simulated passthrough',
        join(out, 'Mochi-PICO-XR.mp4'),
      ],
      { stdio: ['pipe', 'ignore', 'inherit'] },
    )
    finish = once(enc, 'close')
  }
  let next = 0
  const start = Date.now()
  const frames = check ? [total - 1] : proofs ? times : Array.from({ length: total }, (_, i) => i)
  for (const k of frames) {
    const result = await page.evaluate(
      async ([first, last, render]) => {
        for (let i = first; i <= last; i++) {
          try {
            const result = await window.shoot.frameAt(i, render && i === last)
            if (i === last) return result
          } catch (e) {
            throw Error(
              'Frame ' + i + ': ' + e.message + ' ' + JSON.stringify(window.shoot.result()) + ' ' + e.stack,
            )
          }
        }
      },
      [next, k, !check],
    )
    if (failure) throw failure
    next = k + 1
    if (result) {
      if (proofs) await writeFile(join(out, k + '.jpg'), Buffer.from(result.jpg, 'base64'))
      if (result.still) await writeFile(join(out, shots.get(k) + '.png'), Buffer.from(result.still, 'base64'))
      if (enc && !enc.stdin.write(Buffer.from(result.jpg, 'base64'))) await once(enc.stdin, 'drain')
    }
    if (k % 90 === 0) console.log(k + ' / ' + total, ((Date.now() - start) / 1000).toFixed(1) + 's')
  }
  if (enc) {
    enc.stdin.end()
    const [code] = await finish
    if (code) throw Error('ffmpeg failed with code ' + code)
  }
  const result = await page.evaluate(() => window.shoot.result())
  console.log(result)
  if (!result.ok) throw Error('Incomplete demo')
} finally {
  if (enc && enc.exitCode === null) enc.kill()
  await browser.close()
}

if (enc) await import('./preview.mjs')
