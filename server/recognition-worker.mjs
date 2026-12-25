import sherpa from 'sherpa-onnx-node'

// Local offline X-ASR, https://k2-fsa.github.io/sherpa/onnx/x-asr/javascript-api.html
let recognizer
function transcribe({ files, pcm }) {
  const samples = new Float32Array(pcm.length / 2)
  try {
    let peak = 0
    for (let i = 0; i < samples.length; i++) {
      const sample = pcm.readInt16LE(i * 2)
      peak = Math.max(peak, Math.abs(sample))
      samples[i] = sample / 32768
    }
    if (peak < 48) return '' // Skip digital silence and very low input noise.
    const { encoder, decoder, joiner, tokens } = files
    recognizer ??= new sherpa.OfflineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: { transducer: { encoder, decoder, joiner }, tokens, numThreads: 2, provider: 'cpu', debug: 0 },
    })
    const stream = recognizer.createStream()
    stream.acceptWaveform({ sampleRate: 16000, samples })
    recognizer.decode(stream)
    return recognizer.getResult(stream).text
  } finally {
    pcm.fill(0)
    samples.fill(0)
  }
}

process.once('disconnect', () => process.exit(0))
process.on('message', request => {
  let text
  try {
    text = transcribe(request)
  } catch {
    // Never expose native diagnostics, speech or intermediate data in logs.
    text = { error: true }
  }
  if (process.connected) process.send(text)
})
