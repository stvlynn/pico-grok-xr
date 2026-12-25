// A private Chromium profile with fake input. Account and transcription responses
// are fixtures. No account, real microphone, or network service is accessed.
import assert from 'node:assert/strict'
import { installXR } from './mock-xr.mjs'
import { withSampleMicrophone } from './preview.mjs'
const url = new URL(process.env.URL || 'http://127.0.0.1:5173/')
const browser = await withSampleMicrophone(url, true)
const page = await browser.newPage({ viewport: { width: 928, height: 720 }, serviceWorkers: 'block' })
page.setDefaultTimeout(8500)
const errors = [],
  creations = [],
  messages = [],
  transcripts = ['岛屿。', '整理资料。', '今天先做什么？', '新搭档。']
let calls = 0
try {
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  await page.route('**/*', r => {
    const req = r.request(),
      t = new URL(req.url())
    if (t.origin === url.origin) {
      if (t.pathname === '/api/chat/status')
        return r.fulfill({ json: { mode: 'sdk', bots: [], label: 'Grok Bot' } })
      if (t.pathname === '/api/voice' && req.method() === 'POST') {
        assert.ok(req.postDataBuffer().length > 8000)
        return r.fulfill({ json: { text: transcripts[calls++] } })
      }
      if (t.pathname === '/api/chat/bots' && req.method() === 'POST') {
        const { name, role, shape, color } = req.postDataJSON()
        creations.push(req.postDataJSON())
        return r.fulfill({ json: { id: 'island', name, role, shape, color } })
      }
      if (t.pathname === '/api/chat' && req.method() === 'POST') {
        messages.push(req.postDataJSON())
        return r.fulfill({
          contentType: 'application/x-ndjson',
          body: '{"delta":"先整理资料。"}\n{"done":true}\n',
        })
      }
      if (req.method() === 'GET' && !t.pathname.startsWith('/api/')) return r.continue()
    }
    errors.push('Unexpected request ' + t.pathname)
    return r.abort()
  })
  await page.addInitScript(installXR)
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.locator('#connection[data-mode=sdk]').waitFor()
  await page.click('#settings')
  await page.locator('#auto-voice').check()
  await page.waitForFunction(
    () => document.getElementById('auto-voice').checked && !document.getElementById('auto-voice').disabled,
  )
  await page.click('#close')
  await page.click('#xr')
  await page.waitForFunction(() => document.querySelector('#mr-status').textContent === '确认桌面')
  await page.evaluate(() => window.syntheticXR.configure({ manual: true }))
  const tap = async (x, y) => page.evaluate(point => window.syntheticXR.select(point), [x, y, -1.015])
  const waitFor = async phase =>
    page.waitForFunction(p => document.querySelector('#mr-status').dataset.voice === p, phase)
  async function dictate(y) {
    await tap(0.25, y)
    await waitFor('listening')
    await page.waitForTimeout(1540)
    await tap(0.105, -0.143)
    await waitFor('idle')
  }
  await page.evaluate(() => window.syntheticXR.select())
  await tap(-0.225, -0.163) // add
  await tap(0.094, -0.052) // create
  await tap(-0.093, -0.147) // next shape
  await tap(0.024, -0.057) // purple
  await dictate(0.066)
  await dictate(0.001)
  assert.equal(calls, 2)
  await tap(0.156, -0.146)
  assert.equal(creations.length, 0)
  await tap(-0.18, -0.14) // go back
  assert.equal(creations.length, 0)
  await tap(0.156, -0.146)
  await tap(0.128, -0.139)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('mochi.2.desk.sdk') || '[]').length === 1)
  assert.deepEqual(creations, [
    { mode: 'sdk', confirmed: true, name: '岛屿', role: '整理资料', shape: 'star', color: '#9159FE' },
  ])
  await page.evaluate(async () => {
    const x = window.syntheticXR
    x.disconnect()
    await x.frames(52)
    x.hand([0, -0.14, -0.3], false, x.desk(0, 0.08, 0))
    await x.frames(57)
  })
  await waitFor('listening')
  await page.waitForTimeout(1540)
  await tap(0.204, -0.14)
  await waitFor('review')
  assert.equal(calls, 3)
  assert.equal(messages.length, 0)
  await tap(0.158, -0.139)
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem('mochi.2.log.sdk.island') || '[]')[1]?.content === '先整理资料。',
  )
  assert.deepEqual(messages, [
    { mode: 'sdk', remoteId: 'island', messages: [{ role: 'user', content: transcripts[2] }] },
  ])
  await page.evaluate(() => window.syntheticXR.end())
  await page.click('#settings')
  assert.equal(await page.locator('#auto-voice').isChecked(), false)
  await page.click('#close')
  await page.getByRole('button', { name: '与岛屿聊天' }).click()
  await page.click('#mic')
  await page.waitForSelector('#voicebox[data-phase=listening]')
  await page.click('#dismiss')
  await page.click('#add')
  await page.click('#cloud-new')
  await page.click('#say-name')
  await page.waitForFunction(() => document.getElementById('dictation')?.textContent.includes('秒'))
  await page.waitForTimeout(1600)
  await page.click('#say-name')
  await page.waitForFunction(() => document.getElementById('nickname')?.value === '新搭档')
  await page.click('#close')
  assert.equal(creations.length, 1)
  assert.equal(messages.length, 1)
  assert.equal(calls, 4)
  assert.deepEqual(errors, [])
  console.log(
    'Mock Grok Bot account passed: voice-only XR creation, explicit approval, dwell-to-talk, subtitle review, isolated text delivery and cancellation.',
  )
} catch (e) {
  console.error({
    calls,
    creations,
    messages,
    errors,
    state: await page.evaluate(() => [
      document.querySelector('#mr-status')?.outerHTML,
      window.syntheticXR.state(),
    ]),
  })
  throw e
} finally {
  await browser.close()
}
