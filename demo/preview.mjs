// Produce small README assets from the actual film and stills. No extra browser run.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const media = fileURLToPath(new URL('../docs/media/', import.meta.url))
const ffmpeg = args =>
  execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-y', ...args], {
    cwd: media,
    stdio: 'inherit',
  })
ffmpeg([
  '-ss',
  '6.8',
  '-t',
  '4.9',
  '-i',
  'Mochi-PICO-XR.mp4',
  '-filter_complex',
  '[0:v]fps=10,scale=672:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle',
  '-loop',
  '0',
  'preview.gif',
])
mkdirSync(new URL('../docs/media/thumbs/', import.meta.url), { recursive: true })
for (const shot of ['table', 'calibration', 'pickup', 'point', 'listening', 'review', 'subtitles', 'customize']) {
  ffmpeg([
    '-i',
    shot + '.png',
    '-vf',
    'scale=672:-2:flags=lanczos',
    '-q:v',
    '2',
    '-frames:v',
    '1',
    '-update',
    '1',
    'thumbs/' + shot + '.jpg',
  ])
}
