import { readFileSync, existsSync, createReadStream, statSync } from 'node:fs'
import { createServer as http, type RequestListener } from 'node:http'
import { createServer as https } from 'node:https'
import { resolve, extname, sep } from 'node:path'

if (existsSync('.env')) process.loadEnvFile('.env')
if (process.argv.includes('--sdk')) process.env.GROK_BOT_TOKEN_FILE ||= '~/.config/mochi-xr/session.json'
const { voiceApi } = await import('./voice.ts')
const { api } = await import('./index.ts')
const { PICO_CERT, PICO_KEY, PICO_ORIGIN, PICO_PAIR_CODE, PORT } = process.env
const tls = !!(PICO_CERT && PICO_KEY)
const root = resolve('dist')
if (!existsSync(resolve(root, 'index.html'))) throw new Error('请先运行 npm run build')
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}
const serve: RequestListener = (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  )
  res.setHeader('Permissions-Policy', 'xr-spatial-tracking=(self), microphone=(self)')
  voiceApi(req, res, () =>
    api(req, res, () => {
      try {
        const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
        const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
        const type = mime[extname(file)]
        if (
          !['GET', 'HEAD'].includes(req.method ?? '') ||
          !type ||
          !file.startsWith(root + sep) ||
          !statSync(file).isFile()
        )
          throw Error()
        res.setHeader('Content-Type', type)
        res.setHeader(
          'Cache-Control',
          path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        )
        if (req.method === 'HEAD') return res.end()
        createReadStream(file)
          .on('error', () => res.destroy())
          .pipe(res)
      } catch {
        res.writeHead(404).end('Not found')
      }
    }),
  )
}
const server = tls ? https({ cert: readFileSync(PICO_CERT), key: readFileSync(PICO_KEY) }, serve) : http(serve)
const port = Number(PORT || 4173)
const host =
  tls && PICO_ORIGIN?.startsWith('https://') && (PICO_PAIR_CODE?.length ?? 0) >= 12 ? '0.0.0.0' : '127.0.0.1'
server.listen(port, host, () =>
  console.log(
    'Mochi XR · ' + (host === '0.0.0.0' ? PICO_ORIGIN : (tls ? 'https' : 'http') + '://localhost:' + port),
  ),
)
