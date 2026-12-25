// Explicit, user-run browser login. Never read the desktop client's session.
import { createLogin, pollLogin } from 'grok-bot-sdk'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, rename, writeFile, lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const directory = join(homedir(), '.config', 'mochi-xr')
const path = join(directory, 'session.json')
async function login() {
  console.log('Mochi 使用社区版 grok-bot-sdk。请确认浏览器中的账号和权限，只有你确认授权后才会保存会话。')
  const flow = createLogin()
  const url = new URL(flow.loginUrl)
  if (url.origin !== 'https://cursor.com') throw new Error()
  console.log('请在这台电脑的浏览器打开以下一次性登录链接，不要分享给其他人。\n' + url.href)
  if (process.platform === 'darwin' && !process.argv.includes('--no-open')) {
    execFile('/usr/bin/open', [url.href], () => {})
  }
  const session = await pollLogin(flow)
  if (!session.accessToken) throw new Error()
  await mkdir(directory, { mode: 0o700, recursive: true })
  const dir = await lstat(directory)
  if (!dir.isDirectory() || (process.getuid && (dir.uid !== process.getuid() || (dir.mode & 0o077) !== 0)))
    throw new Error()
  const temp = join(directory, '.session-' + randomUUID())
  // The SDK cannot refresh automatically. Don't retain an unused refresh token.
  await writeFile(
    temp,
    JSON.stringify({ accessToken: session.accessToken, selectedTeamId: session.selectedTeamId }),
    { mode: 0o600, flag: 'wx' },
  )
  await rename(temp, path)
  console.log(
    '已写入个人配置目录。执行 npm run start:grok 启动，也可在项目 .env 中设置 GROK_BOT_TOKEN_FILE=~/.config/mochi-xr/session.json 后重启服务。',
  )
}

if (process.argv.includes('--help')) {
  console.log('npm run login [-- --no-open]   通过独立浏览器授权，在 ~/.config/mochi-xr/session.json 保存会话。')
} else {
  login().catch(() => {
    console.error('授权或保存失败。请检查账号、网络以及个人配置目录权限，再重新运行。')
    process.exitCode = 1
  })
}
