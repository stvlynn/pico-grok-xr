// Manual visual QA for the spatial panel. PNGs are transparent simulation
// frames, never a camera capture or a substitute for testing on the headset.
import { launch } from './preview.mjs'
import { installXR } from './mock-xr.mjs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 840 } })
  const url = process.env.URL || 'http://127.0.0.1:5173'
  await page.route('**/api/chat/status', r => r.fulfill({ json: { mode: 'demo', label: '本地演示', bots: [] } }))
  await page.addInitScript(installXR)
  page.on('pageerror', e => console.error(e))
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.click('#xr')
  await page.waitForFunction(() => document.querySelector('#mr-status')?.textContent === '确认桌面', null, {
    timeout: 6000,
  })
  for (const step of ['guide', 'desk', 'chat', 'creator']) {
    const png = await page.evaluate(async step => {
      const x = window.syntheticXR
      if (step === 'desk') await x.select()
      if (step === 'chat') {
        await x.select(x.desk(0.158, 0.077, 0.153))
        x.viewer([0, 0, 0], [0, -0.12, -1])
      }
      if (step === 'creator') {
        await x.select([0.271, 0.138, -1.014])
        await x.select([-0.225, -0.163, -1.015])
        await x.select([0.094, -0.052, -1.015])
      }
      x.disconnect()
      await x.frames(3)
      return new Promise(resolve =>
        x.session.requestAnimationFrame(() => resolve(document.getElementById('stage').toDataURL())),
      )
    }, step)
    const path = join(tmpdir(), 'mochi-xr-' + step + '.png')
    await writeFile(path, Buffer.from(png.split(',')[1], 'base64'))
    console.log(path)
  }
} finally {
  await browser.close()
}
