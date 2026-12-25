import assert from 'node:assert/strict'
import { withSampleMicrophone } from './preview.mjs'
const url = process.env.URL || 'http://127.0.0.1:5173/'
const browser = await withSampleMicrophone(url)
const page = await browser.newPage({ viewport: { width: 1220, height: 820 }, serviceWorkers: 'block' })
const errors = []
let mode = 'demo'
const creations = []
page.setDefaultTimeout(9500)
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 200))
})
await page.route('**/*', route => {
  const request = route.request()
  const target = new URL(request.url())
  if (
    target.origin === new URL(url).origin &&
    target.pathname === '/api/chat/bots' &&
    request.method() === 'POST' &&
    mode === 'sdk'
  ) {
    const { name, role, shape, color } = request.postDataJSON()
    creations.push(request.postDataJSON())
    return route.fulfill({ json: { id: 'cloud', name, role, shape, color } })
  }
  if (target.origin !== new URL(url).origin || request.method() !== 'GET') {
    errors.push('Unexpected request ' + target.pathname)
    return route.abort()
  }
  if (target.pathname === '/api/chat/status') {
    return route.fulfill({
      json:
        mode === 'demo'
          ? { mode: 'demo', label: '本地演示', bots: [] }
          : {
              mode,
              label: 'Grok Bot',
              bots: [
                { id: 'a', name: '小竹', shape: 'leaf', color: '#89CD76', role: '计划助手' },
                { id: 'b', name: '<img src=x>', shape: 'square' },
              ],
            },
    })
  }
  return route.continue()
})
const get = id => page.locator('#' + id)
const click = id => get(id).click()
const chat = name => page.getByRole('button', { name: '与' + name + '聊天', exact: true }).click()
const start = async () => {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await get('loading').waitFor({ state: 'hidden' })
  await page.locator('.name').first().waitFor()
}
try {
  await start()
  assert.equal(await page.locator('.name').count(), 5)
  await click('greeting')
  await page.waitForSelector('#voicebox[data-phase=listening]')
  assert.equal(await get('who').textContent(), '暖暖')
  await click('discard')
  await click('dismiss')
  await click('add')
  assert.equal(await page.locator('#shape option').count(), 26)
  await get('shape').selectOption('pumpkin')
  await page.locator('#colors button').nth(2).click()
  await get('nickname').fill('团子')
  await get('role').fill('写作搭档')
  await click('save')
  await chat('团子')
  assert.equal(await get('role-label').textContent(), '写作搭档')
  await page.locator('#quick button').nth(1).click()
  await page.locator('#mic[aria-label="开始说话"]').waitFor()
  assert.match(await page.locator('.message.assistant').last().textContent(), /闹钟/)
  assert.equal(await page.locator('#chat input,#chat textarea').count(), 0)
  await click('dismiss')
  await chat('阿蓝')
  assert.equal(await page.locator('.message.user').count(), 0)
  await page.locator('#quick button').nth(2).click()
  await page.locator('#mic[aria-label="停止等待"]').click()
  assert.equal(await get('review').textContent(), '帮我安排今天')
  assert.match(await get('error').textContent(), /停止/)
  await click('discard')
  assert.equal(await get('review').isVisible(), false)
  await click('dismiss')
  await start()
  await chat('团子')
  assert.equal(await page.locator('.message.user').count(), 1)
  await click('edit')
  assert.equal(await get('shape').inputValue(), 'pumpkin')
  await get('nickname').fill('新团子')
  await click('save')
  assert.equal(await get('who').textContent(), '新团子')
  await click('clear')
  await click('confirm')
  assert.equal(await page.locator('.message.user').count(), 0)
  await click('edit')
  await click('delete')
  await click('confirm')
  assert.equal(await page.locator('.name').count(), 5)
  await click('reset')
  await click('play')
  await page.locator('#popover button').nth(1).click()
  await click('settings')
  await get('names').uncheck()
  await get('reduced').check()
  await click('close')
  assert.equal(await page.locator('.name:visible').count(), 0)
  await click('settings')
  await get('names').check()
  await click('close')
  await click('help')
  await click('got-it')
  await click('xr')
  assert.match(await get('dialog').textContent(), /PICO/)
  await click('got-it')
  await page.waitForTimeout(350)
  const tag = page.getByRole('button', { name: '与暖暖聊天' })
  const box = await tag.boundingBox()
  const x = box.x + box.width / 2,
    y = box.y - 92
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 152, y + 5, { steps: 7 })
  await page.waitForTimeout(340)
  await page.mouse.up()
  await page.waitForTimeout(360)
  assert.ok((await tag.boundingBox()).x > box.x + 45, 'drag must move the 3D target')
  assert.ok(!(await get('chat').isVisible()), 'a flick cannot open chat')
  await click('reset')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(380)
  for (const element of await page.locator('.dock,#xr,.name').all()) {
    const bounds = await element.boundingBox()
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 391)
  }
  await chat('星宝')
  assert.ok(await get('voicebox').isVisible())
  await click('dismiss')
  mode = 'bridge'
  await click('settings')
  await click('reconnect')
  await page.locator('#connection[data-mode=bridge]').waitFor()
  assert.equal(await page.locator('.name').count(), 2)
  await chat('<img src=x>')
  assert.equal(await get('who').textContent(), '<img src=x>')
  assert.equal(await page.locator('#who img').count(), 0)
  await click('edit')
  await click('delete')
  await click('confirm')
  await click('add')
  assert.equal(await get('remote').inputValue(), 'b')
  await click('save')
  assert.equal(await page.locator('.name').count(), 2)
  mode = 'sdk'
  await click('settings')
  await click('reconnect')
  await page.locator('#connection[data-mode=sdk]').waitFor()
  await click('add')
  await click('cloud-new')
  await get('nickname').fill('小紫')
  await get('role').fill('研究员')
  await get('shape').selectOption('star')
  await page.locator('#colors button').nth(3).click()
  await click('save')
  assert.match(await get('review-name').textContent(), /小紫/)
  await click('back')
  await click('save')
  assert.equal(creations.length, 0)
  await click('cloud-go')
  await chat('小紫')
  assert.deepEqual(creations, [
    { mode: 'sdk', confirmed: true, name: '小紫', role: '研究员', shape: 'star', color: '#9159FE' },
  ])
  assert.equal(await page.locator('#quick:visible').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Desktop and portrait layouts, 3D drag, creator, editing, history isolation, cancellation and roster passed.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/mochi-failure.png' }).catch(() => {})
  console.error(errors)
  throw e
} finally {
  await browser.close()
}
