import { providerWithTransport } from "./provider.js"
import { googleSettings } from "./transport.js"
import type { VoiceProvider } from "./types.js"

/** Server-only. Fixed Developer API origins/models; no fallback or retries. */
export function createGeminiVoiceProvider(options: {
  apiKey: string
}): VoiceProvider {
  return providerWithTransport(options.apiKey, googleSettings)
}

export {
  VoiceProviderError,
  voiceProviderLimits,
  type VoiceProvider,
  type VoiceResponse,
  type VoiceOutput,
  type VoiceContextMessage,
  type VoiceFailureCode,
} from "./types.js"
