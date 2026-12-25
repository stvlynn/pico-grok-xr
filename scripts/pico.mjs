// Reverse only a fixed localhost port, and only on the selected headset.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function selectHeadset(listing, requested) {
  const online = listing
    .trim()
    .split('\n')
    .filter(line => /^\S+\s+device\b/.test(line))
  const choices = online.filter(line => {
    const serial = line.trim().split(/\s+/)[0]
    return requested ? serial === requested : /(?:model|device|product):\S*pico/i.test(line)
  })
  if (choices.length !== 1)
    throw Error(
      '未识别到唯一的 PICO 头显。请连接头显并授权 USB 调试。如果型号未列出 PICO 或有多台，请用 PICO_SERIAL 指定 adb devices -l 的头显序列号。',
    )
  return choices[0].trim().split(/\s+/)[0]
}
export function openOnHeadset(adb, env, args) {
  if (args.includes('--help')) {
    console.log(
      '先启动 npm start 或 npm run start:grok，再运行 npm run pico。仅检测可运行 npm run pico -- --check。',
    )
    return
  }
  const serial = selectHeadset(adb('devices', '-l'), env.PICO_SERIAL)
  if (args.includes('--check')) {
    console.log('已识别到一台可调试的头显。')
    return
  }
  if (env.PICO_CERT || env.PICO_KEY)
    throw Error('HTTPS 局域网模式请直接在头显打开 PICO_ORIGIN。USB 转发请使用默认回环服务。')
  const port = Number(env.PORT || 4173)
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw Error('请检查 PORT')
  const tuple = 'tcp:' + port
  const run = (...a) => adb('-s', serial, ...a)
  const existing = run('reverse', '--list')
    .trim()
    .split('\n')
    .map(line => line.split(/\s+/))
    .find(words => words.at(-2) === tuple)
  if (existing && existing.at(-1) !== tuple) throw Error('头显端口已有其他转发，请换用其他 PORT。')
  if (!existing) run('reverse', '--no-rebind', tuple, tuple)
  const url = 'http://localhost:' + port + '/'
  console.log('已转发 ' + url + '，若未自动打开，请在 PICO 浏览器输入该地址。')
  run('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url)
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync('.env')) process.loadEnvFile('.env')
  try {
    openOnHeadset(
      (...args) => execFileSync('adb', args, { encoding: 'utf8', timeout: 10000 }),
      process.env,
      process.argv.slice(2),
    )
  } catch (e) {
    console.error(e.code === 'ENOENT' ? '请先安装 Android Platform Tools。' : e.message)
    process.exitCode = 1
  }
}
