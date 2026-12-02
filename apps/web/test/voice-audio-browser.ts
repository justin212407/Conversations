// Test-only entry: synthetic 48 kHz media exercises the production audio adapter.
// No production route imports this module and no owner microphone is opened.
import {
  openVoiceAudio,
  type VoiceAudio,
} from "../modules/workspace/voice/audio"
import {
  documentVoiceMediaOwner,
  type VoiceMediaLease,
} from "../modules/workspace/voice/ownership"
import { createVoiceController } from "../modules/workspace/voice/controller"
import { pendingRequests } from "../modules/workspace/pending"

const nativeContext = globalThis.AudioContext
const contexts: AudioContext[] = []
class ObservedContext extends nativeContext {
  constructor(options?: AudioContextOptions) {
    super(options)
    contexts.push(this)
  }
}
globalThis.AudioContext = ObservedContext
let audio: VoiceAudio | undefined,
  lease: VoiceMediaLease | undefined,
  source: AudioContext | undefined,
  gain: GainNode | undefined,
  stream: MediaStream | undefined,
  requested = 0,
  starts = 0,
  ends = 0,
  frames = 0,
  malformed = 0,
  failures = 0,
  acknowledged = 0,
  ackAt = 0,
  startedAt = 0,
  maxSample = 0
const controller = new AbortController()
Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
  configurable: true,
  value: async () => {
    requested++
    return stream!
  },
})
async function initialize() {
  source = new nativeContext({ sampleRate: 48000 })
  const oscillator = source.createOscillator()
  oscillator.frequency.value = 440
  gain = source.createGain()
  gain.gain.value = 0
  const destination = source.createMediaStreamDestination()
  oscillator.connect(gain).connect(destination)
  oscillator.start()
  await source.resume()
  stream = destination.stream
  lease = documentVoiceMediaOwner().claim()
  audio = await lease.acquire(() =>
    openVoiceAudio({
      signal: controller.signal,
      ownership: lease!,
      onSpeech(event) {
        if (event.type === "start") starts++
        if (event.type === "end") ends++
        if (event.type === "audio") {
          frames++
          if (event.pcm.byteLength !== 3200) malformed++
          const data = new DataView(
            event.pcm.buffer,
            event.pcm.byteOffset,
            event.pcm.byteLength
          )
          for (let i = 0; i < event.pcm.byteLength; i += 2)
            maxSample = Math.max(maxSample, Math.abs(data.getInt16(i, true)))
        }
      },
      onFailure() {
        failures++
        void lease?.close().catch(() => {})
      },
    })
  )
  audio.capture(true)
  document.querySelector("button")!.textContent = "Ready"
}
const button = document.createElement("button")
button.textContent = "Initialize synthetic audio"
button.onclick = () => {
  void initialize().catch(() => {
    button.textContent = "Audio unavailable"
  })
}
document.body.append(button)
const fixture = {
  stats: () => ({
    requested,
    starts,
    ends,
    frames,
    malformed,
    failures,
    acknowledged,
    ackAt,
    startedAt,
    maxSample,
    processingRates: contexts.map((c) => c.sampleRate),
    contextStates: contexts.map((c) => c.state),
    sourceRate: source?.sampleRate,
    tracks: stream?.getTracks().map((t) => t.readyState),
    ownership: documentVoiceMediaOwner().snapshot(),
  }),
  speak(value: number) {
    gain!.gain.value = value
  },
  play(count: number) {
    audio!.interrupt()
    acknowledged = ackAt = 0
    startedAt = performance.now()
    const pcm = new Uint8Array(4800)
    const data = new DataView(pcm.buffer)
    for (let i = 0; i < 2400; i++)
      data.setInt16(
        i * 2,
        Math.sin((i / 24000) * 2 * Math.PI * 440) * 3000,
        true
      )
    for (let i = 1; i <= count; i++) audio!.play(pcm, i)
    audio!.finish(count, () => {
      acknowledged++
      ackAt = performance.now()
    })
  },
  interrupt: () => audio!.interrupt(),
  overflow() {
    audio!.interrupt()
    try {
      for (let i = 1; i <= 301; i++) audio!.play(new Uint8Array(4800), i)
      return false
    } catch {
      audio!.interrupt()
      return true
    }
  },
  async close() {
    controller.abort()
    await lease?.close().catch(() => {})
    await source?.close()
  },
  async tryReplacement() {
    let admissions = 0
    const id = crypto.randomUUID()
    const replacement = createVoiceController({
      accountId: crypto.randomUUID(),
      conversationId: id,
      pending: pendingRequests(() => sessionStorage),
      intent: null,
      onChange() {},
      api: {
        start: async () => {
          admissions++
          throw new Error("Unexpected admission")
        },
        status: async () => {
          throw new Error("Unexpected status")
        },
        end: async () => {
          throw new Error("Unexpected Stop")
        },
        ticket: async () => {
          throw new Error("Unexpected ticket")
        },
      },
    })
    await replacement.start()
    const result = { ...replacement.snapshot(), admissions }
    replacement.close()
    return result
  },
  stall() {
    const end = performance.now() + 750
    while (performance.now() < end) {
      /* Exhaust four worklet credits. */
    }
  },
}
declare global {
  var voiceAudioFixture: typeof fixture
}
globalThis.voiceAudioFixture = fixture
