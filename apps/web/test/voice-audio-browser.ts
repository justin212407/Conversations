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
let rejectNextStart = false,
  disconnectedSources = 0
class ObservedContext extends nativeContext {
  constructor(options?: AudioContextOptions) {
    super(options)
    contexts.push(this)
  }
  createBufferSource() {
    const node = super.createBufferSource()
    const start = node.start.bind(node),
      disconnect = node.disconnect.bind(node)
    node.start = (when, offset, duration) => {
      if (rejectNextStart) {
        rejectNextStart = false
        throw new Error("Synthetic rejected start")
      }
      start(when, offset, duration)
    }
    node.disconnect = () => {
      disconnectedSources++
      disconnect()
    }
    return node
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
async function prepareSource() {
  if (source && source.state !== "closed") await source.close()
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
}
async function initialize() {
  await prepareSource()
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
  rejectedStart() {
    audio!.interrupt()
    acknowledged = ackAt = 0
    startedAt = performance.now()
    audio!.play(new Uint8Array(4800), 1)
    const disconnectedBefore = disconnectedSources
    rejectNextStart = true
    let rejected = false,
      rejectedAck = false
    try {
      audio!.play(new Uint8Array(4800), 2)
    } catch {
      rejected = true
    }
    try {
      audio!.finish(2, () => {
        acknowledged++
      })
    } catch {
      rejectedAck = true
    }
    audio!.finish(1, () => {
      acknowledged++
      ackAt = performance.now()
    })
    return {
      rejected,
      rejectedAck,
      disconnected: disconnectedSources - disconnectedBefore,
    }
  },
  async cancelledAcquisition() {
    await lease?.close().catch(() => {})
    await prepareSource()
    const before = contexts.length,
      signal = new AbortController().signal
    const original = navigator.mediaDevices.getUserMedia
    let grant!: () => void
    const permission = new Promise<void>((resolve) => {
      grant = resolve
    })
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        requested++
        await permission
        return stream!
      },
    })
    lease = documentVoiceMediaOwner().claim()
    const owner = lease
    const acquiring = owner.acquire(() =>
      openVoiceAudio({
        signal,
        ownership: owner,
        onSpeech() {},
        onFailure() {},
      })
    )
    void acquiring.catch(() => {})
    const joining = owner.close()
    grant()
    let rejected = false
    try {
      await acquiring
    } catch {
      rejected = true
    }
    await joining
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: original,
    })
    return {
      rejected,
      signalAborted: signal.aborted,
      allocations: contexts.length - before,
      tracks: stream!.getTracks().map((t) => t.readyState),
      ownership: documentVoiceMediaOwner().snapshot(),
    }
  },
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
