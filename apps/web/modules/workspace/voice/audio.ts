import { VOICE_LIMITS } from "@conversations/shared"
import { speechDetector, type SpeechEvent } from "./input"
import type { VoiceMediaLease } from "./ownership"

export interface VoiceAudio {
  capture(enabled: boolean): void
  play(pcm: Uint8Array, frame: number): void
  finish(lastFrame: number, drained: () => void): void
  interrupt(): void
  close(): Promise<void>
}
export type OpenVoiceAudio = (options: {
  signal: AbortSignal
  ownership: VoiceMediaLease
  onSpeech: (event: SpeechEvent) => void
  onFailure: () => void
}) => Promise<VoiceAudio>

/** Actual browser adapter. No device is requested until explicit Start calls it. */
export const openVoiceAudio: OpenVoiceAudio = async (options) => {
  if (options.signal.aborted) throw new Error("Voice cancelled")
  if (
    !globalThis.isSecureContext ||
    !navigator.mediaDevices?.getUserMedia ||
    !globalThis.AudioContext ||
    !globalThis.AudioWorkletNode
  )
    throw new Error("Voice audio unavailable")
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false,
    },
    video: false,
  })
  let context: AudioContext | undefined,
    source: MediaStreamAudioSourceNode | undefined,
    worklet: AudioWorkletNode | undefined,
    enabled = false,
    closing = false,
    closed: Promise<void> | undefined,
    epoch = 0,
    nextTime = 0,
    scheduled = 0,
    drain: (() => void) | undefined
  const playing = new Set<AudioBufferSourceNode>()
  const detector = speechDetector(options.onSpeech)
  function interrupt() {
    epoch++
    drain = undefined
    nextTime = scheduled = 0
    for (const node of playing) {
      node.onended = null
      try {
        node.stop()
      } catch {
        /* Already ended. */
      }
      node.disconnect()
    }
    playing.clear()
  }
  function close(): Promise<void> {
    if (closed) return closed
    closing = true
    enabled = false
    detector.reset()
    interrupt()
    options.signal.removeEventListener("abort", abort)
    globalThis.removeEventListener("pagehide", failed)
    for (const track of stream.getTracks()) {
      track.removeEventListener("ended", failed)
      track.stop()
    }
    source?.disconnect()
    if (worklet) {
      worklet.port.onmessage = null
      worklet.onprocessorerror = null
      worklet.port.close()
      worklet.disconnect()
    }
    if (context) context.onstatechange = null
    closed = (
      context && context.state !== "closed"
        ? context.close()
        : Promise.resolve()
    ).catch(() => {
      throw new Error("Voice audio cleanup failed")
    })
    void closed.catch(() => {})
    return closed
  }
  function abort() {
    void close()
  }
  function failed() {
    if (!closing) options.onFailure()
  }
  // This capability exists before context/worklet setup can throw or await.
  // A rejected initialization close remains owned even without a VoiceAudio handoff.
  options.signal.addEventListener("abort", abort, { once: true })
  options.ownership.own(close)
  try {
    if (options.signal.aborted || closing) throw new Error("Voice cancelled")
    context = new AudioContext({
      sampleRate: VOICE_LIMITS.inputSampleRate,
      latencyHint: "interactive",
    })
    if (
      context.sampleRate !== VOICE_LIMITS.inputSampleRate ||
      !context.audioWorklet
    )
      throw new Error("Unsupported audio processing rate")
    await context.resume()
    if (options.signal.aborted || closing || context.state !== "running")
      throw new Error("Voice cancelled")
    await context.audioWorklet.addModule("/voice-capture-worklet.js")
    if (options.signal.aborted || closing) throw new Error("Voice cancelled")
    worklet = new AudioWorkletNode(context, "conversation-capture", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: "explicit",
    })
    worklet.port.onmessage = (event: MessageEvent<unknown>) => {
      if (closing) return
      try {
        if (
          !(event.data instanceof ArrayBuffer) ||
          event.data.byteLength !== 6400
        )
          throw new Error("Unsupported capture frame")
        if (enabled) detector.push(new Float32Array(event.data))
        worklet?.port.postMessage("credit")
      } catch {
        failed()
      }
    }
    worklet.onprocessorerror = failed
    source = context.createMediaStreamSource(stream)
    source.connect(worklet)
    // Processor outputs silence; capture never loops microphone audio to speakers.
    worklet.connect(context.destination)
    context.onstatechange = () => {
      if (!closing && context?.state !== "running") failed()
    }
    for (const track of stream.getTracks())
      track.addEventListener("ended", failed)
    globalThis.addEventListener("pagehide", failed)
    const output = context
    return {
      capture(value) {
        if (closing) return
        enabled = value
        if (!value) detector.reset()
      },
      play(pcm, frame) {
        if (
          closing ||
          output.state !== "running" ||
          !pcm.byteLength ||
          pcm.byteLength % 2 ||
          pcm.byteLength > VOICE_LIMITS.outputFrameBytes ||
          frame !== scheduled + 1 ||
          playing.size >= 4096
        )
          throw new Error("Invalid voice playback")
        const duration = pcm.byteLength / 2 / VOICE_LIMITS.outputSampleRate
        const start = Math.max(output.currentTime + 0.02, nextTime)
        if (
          (start + duration - output.currentTime) * 1000 >
          VOICE_LIMITS.playbackQueueMs
        )
          throw new Error("Voice playback queue exceeded")
        const audio = output.createBuffer(
          1,
          pcm.byteLength / 2,
          VOICE_LIMITS.outputSampleRate
        )
        const data = audio.getChannelData(0)
        const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
        for (let i = 0; i < data.length; i++)
          data[i] = view.getInt16(i * 2, true) / 32768
        const node = output.createBufferSource()
        node.buffer = audio
        node.connect(output.destination)
        const current = epoch
        node.onended = () => {
          node.disconnect()
          playing.delete(node)
          if (!closing && epoch === current && !playing.size && drain) {
            const done = drain
            drain = undefined
            done()
          }
        }
        playing.add(node)
        try {
          node.start(start)
        } catch {
          node.onended = null
          playing.delete(node)
          try {
            node.stop()
          } catch {
            /* A never-started source cannot stop. */
          }
          node.disconnect()
          throw new Error("Voice playback could not start")
        }
        // A frame becomes eligible for final acknowledgement only after start.
        nextTime = start + duration
        scheduled = frame
      },
      finish(lastFrame, done) {
        if (closing || lastFrame !== scheduled || lastFrame < 1 || drain)
          throw new Error("Invalid playback acknowledgement")
        if (!playing.size) done()
        else drain = done
      },
      interrupt,
      close,
    }
  } catch {
    await close()
    throw new Error("Voice audio unavailable")
  }
}
