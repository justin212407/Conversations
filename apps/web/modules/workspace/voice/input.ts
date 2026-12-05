import { VOICE_LIMITS } from "@conversations/shared"

export type SpeechEvent =
  | { type: "start" }
  | { type: "audio"; pcm: Uint8Array }
  | { type: "end" }
  | { type: "limit" }

/** 100 ms at the verified processing rate, encoded explicitly as little-endian. */
export function pcm16(samples: Float32Array) {
  if (samples.length !== VOICE_LIMITS.inputFrameBytes / 2)
    throw new Error("Unsupported audio frame")
  const result = new Uint8Array(samples.length * 2)
  const view = new DataView(result.buffer)
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i]!
    if (!Number.isFinite(sample)) throw new Error("Unsupported audio sample")
    const value = Math.max(-1, Math.min(1, sample))
    view.setInt16(i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true)
  }
  return result
}

/** Continuous local VAD: 300 ms pre-roll, 200 ms onset and 800 ms quiet tail. */
export function speechDetector(emit: (event: SpeechEvent) => void) {
  let active = false,
    onset = 0,
    quiet = 0,
    frames = 0,
    floor = 0.003
  let pre: Uint8Array[] = []
  function reset() {
    active = false
    onset = quiet = frames = 0
    floor = 0.003
    pre = []
  }
  return {
    reset,
    push(samples: Float32Array) {
      const pcm = pcm16(samples)
      let energy = 0
      for (const value of samples) energy += value * value
      const rms = Math.sqrt(energy / samples.length)
      const speech = rms >= Math.max(0.018, floor * 3)
      if (!active) {
        pre.push(pcm)
        if (pre.length > 3) pre.shift()
        onset = speech ? onset + 1 : 0
        if (!speech) floor = Math.min(0.01, floor * 0.95 + rms * 0.05)
        if (onset < 2) return
        active = true
        quiet = 0
        frames = pre.length
        emit({ type: "start" })
        for (const chunk of pre) emit({ type: "audio", pcm: chunk })
        pre = []
        return
      }
      if (frames >= VOICE_LIMITS.activityBytes / VOICE_LIMITS.inputFrameBytes) {
        reset()
        emit({ type: "limit" })
        return
      }
      frames++
      emit({ type: "audio", pcm })
      quiet = speech ? 0 : quiet + 1
      if (quiet >= 8) {
        active = false
        onset = quiet = frames = 0
        pre = []
        emit({ type: "end" })
      }
    },
  }
}
