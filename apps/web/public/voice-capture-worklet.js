/* global AudioWorkletProcessor, sampleRate, registerProcessor */
// The AudioContext is verified at 16 kHz before this processor is connected.
// Four transferable frames bound worklet -> main-thread backlog to 400 ms.
class ConversationCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    if (sampleRate !== 16000) throw new Error("Unsupported capture rate")
    this.frame = new Float32Array(1600)
    this.offset = 0
    this.credits = 4
    this.failed = false
    this.port.onmessage = (event) => {
      if (event.data === "credit") this.credits = Math.min(4, this.credits + 1)
    }
  }
  process(inputs) {
    if (this.failed) return true
    const samples = inputs[0]?.[0]
    if (!samples) return true
    let offset = 0
    while (offset < samples.length) {
      const count = Math.min(
        samples.length - offset,
        this.frame.length - this.offset
      )
      this.frame.set(samples.subarray(offset, offset + count), this.offset)
      offset += count
      this.offset += count
      if (this.offset === this.frame.length) {
        if (!this.credits) {
          this.failed = true
          this.port.postMessage("overflow")
          return true
        }
        this.credits--
        this.port.postMessage(this.frame.buffer, [this.frame.buffer])
        this.frame = new Float32Array(1600)
        this.offset = 0
      }
    }
    return true
  }
}
registerProcessor("conversation-capture", ConversationCapture)
