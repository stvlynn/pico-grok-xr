// One mono input, no outputs. Batch short blocks to limit main-thread work in XR.
class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.length = 128 * Math.ceil(sampleRate / 12800)
    this.block = new Float32Array(this.length)
    this.used = 0
  }
  process(inputs) {
    const input = inputs[0]?.[0]
    if (!input) return true
    for (let i = 0; i < input.length; i++) {
      this.block[this.used++] = input[i]
      if (this.used === this.length) {
        this.port.postMessage(this.block, [this.block.buffer])
        this.block = new Float32Array(this.length)
        this.used = 0
      }
    }
    return true
  }
}

registerProcessor('voice-capture', VoiceCapture)
