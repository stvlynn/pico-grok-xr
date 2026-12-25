import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, statSync } from 'node:fs'
import { mkdir, unlink } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const model = 'sherpa-onnx-x-asr-zipformer-transducer-zh-en-punct-int8-2026-06-03'
const source = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/' + model + '.tar.bz2'
const expected = '5d02c36d7b44e886b7c8f0d8e051f8713acab96c264bb6ef9e718be39a6a2224'
const folder = '.models'
const files = [
  'encoder-epoch-99-avg-1.int8.onnx',
  'decoder-epoch-99-avg-1.onnx',
  'joiner-epoch-99-avg-1.int8.onnx',
  'tokens.txt',
  'README.md',
  'test_wavs/0.wav',
]
const sizes = [161015713, 11309084, 2581422, 58806, 96, 321744]
const ready = () =>
  files.every((f, index) => statSync(join(folder, model, f), { throwIfNoEntry: false })?.size === sizes[index])
if (!ready()) {
  await mkdir(folder, { recursive: true })
  console.log('下载本机语音识别模型，约 136 MB。')
  const tmp = join(folder, randomUUID() + '.tar.bz2')
  try {
    const response = await fetch(source, { signal: AbortSignal.timeout(360000) })
    if (!response.ok || !response.body) throw Error('识别模型下载失败，请检查网络后再试。')
    await pipeline(response.body, createWriteStream(tmp, { flags: 'wx', mode: 0o600 }))
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(tmp)) hash.update(chunk)
    if (hash.digest('hex') !== expected) throw Error('模型文件不完整，已取消安装。')
    execFileSync('tar', ['-xjf', tmp, '-C', folder, ...files.map(f => model + '/' + f)], {
      env: { ...process.env, LC_ALL: 'C' },
    })
    if (!ready()) throw Error('模型缺少必要的文件。')
  } finally {
    await unlink(tmp).catch(() => {})
  }
}
console.log('中英双语识别模型已就绪。')
