export type VoiceFailureCode =
  | "provider_unavailable"
  | "provider_error"
  | "timeout"
  | "context_limit"
  | "output_limit"
  | "interrupted"

/** Fixed application errors never retain a provider body, URL or error cause. */
export class VoiceProviderError extends Error {
  constructor(readonly code: VoiceFailureCode) {
    super("Voice provider request failed")
    this.name = "VoiceProviderError"
  }
}

export interface VoiceContextMessage {
  readonly role: "user" | "assistant"
  readonly content: string
}

export type VoiceOutput =
  | { readonly type: "audio"; readonly frame: number; readonly pcm: Uint8Array }
  | { readonly type: "transcript"; readonly content: string }

export interface VoiceResponse {
  /** History and manual activity start have reached the owned open socket. */
  readonly ready: Promise<void>
  /** Provider finality, valid text/audio, and joined connection cleanup. */
  readonly result: Promise<{ transcript: string; finalFrame: number }>
  /** Accepts actual mono16kHz PCM16LE; copies and bounds pending setup audio. */
  pushAudio(pcm: Uint8Array): void
  /** May precede ready; preserves start/audio/end wire ordering. */
  endInput(): void
  /** Cancels and joins ownership; throws a fixed error if cleanup cannot join. */
  close(): Promise<void>
}

export interface VoiceProvider {
  transcribe(pcm: Uint8Array, signal: AbortSignal): Promise<string>
  openResponse(options: {
    context: readonly VoiceContextMessage[]
    signal: AbortSignal
    onOutput: (output: VoiceOutput) => void
  }): VoiceResponse
  close(): Promise<void>
}

export const voiceProviderLimits = Object.freeze({
  inputRate: 16_000,
  outputRate: 24_000,
  inputFrameBytes: 3_200,
  outputFrameBytes: 4_800,
  inputBytes: 960_000,
  queueBytes: 2 * 1024 * 1024,
  responseBytes: 512 * 1024,
  inputCharacters: 16_000,
  outputCharacters: 64_000,
  contextMessages: 100,
  contextCharacters: 64_000,
  setupMs: 15_000,
  transcriptionMs: 15_000,
  inputMs: 30_000,
  responseMs: 45_000,
  joinMs: 1_000,
})
