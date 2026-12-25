import { chromium } from 'playwright'
import { existsSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { homedir } from 'node:os'
const cache = homedir() + '/Library/Caches/ms-playwright'
const local = existsSync(cache)
  ? readdirSync(cache)
      .filter(d => d.startsWith('chromium_headless_shell-'))
      .sort()
      .reverse()
      .map(d => cache + '/' + d + '/chrome-headless-shell-mac-arm64/chrome-headless-shell')
      .find(p => existsSync(p))
  : undefined
export async function launch(extraArgs = []) {
  const executablePath = process.env.CHROME || (existsSync(chromium.executablePath()) ? undefined : local)
  return chromium.launch({
    executablePath,
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...extraArgs],
  })
}
export function withSampleMicrophone(url, loop = false) {
  const sample = resolve(
    '.models/sherpa-onnx-x-asr-zipformer-transducer-zh-en-punct-int8-2026-06-03/test_wavs/0.wav',
  )
  if (!existsSync(sample)) throw Error('Run npm run voice:setup first')
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname))
    throw Error('Use a loopback test server')
  return launch([
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + sample + (loop ? '' : '%noloop'),
  ])
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const browser = await launch()
  const page = await browser.newPage({
    viewport: { width: Number(process.argv[2] || 1360), height: Number(process.argv[3] || 850) },
  })
  page.on('pageerror', e => console.error(e))
  page.on('console', m => {
    if (m.type() === 'error') console.log(m.text().slice(0, 1200))
  })
  await page.goto(process.env.URL || 'http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  // Wait on real render frames, even on a slow software renderer.
  await page.evaluate(async () => {
    for (let i = 0; i < 25; i++) await new Promise(requestAnimationFrame)
  })
  for (const selector of process.argv.slice(4)) await page.locator(selector).first().click({ timeout: 3500 })
  await page.waitForTimeout(450)
  await page.screenshot({ path: '/tmp/mochi-preview.png' })
  await browser.close()
}
