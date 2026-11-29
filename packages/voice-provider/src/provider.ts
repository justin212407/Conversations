import { NetworkOwner, type TransportSettings } from "./transport.js"
import { contextTurns, openLiveResponse } from "./live.js"
import { transcriptionRequest, transcriptionResult } from "./transcription.js"
import { VoiceProviderError, type VoiceProvider } from "./types.js"

interface OwnedWork {
  close(): Promise<void>
}

export function providerWithTransport(
  apiKey: string,
  settings: TransportSettings
): VoiceProvider {
  if (
    typeof apiKey !== "string" ||
    apiKey.length < 16 ||
    apiKey.length > 256 ||
    !/^[\x21-\x7e]+$/.test(apiKey)
  )
    throw new VoiceProviderError("provider_unavailable")
  const jobs = new Set<OwnedWork>()
  let closed = false
  let closing: Promise<void> | undefined
  const admit = () => {
    if (closed || jobs.size >= 40)
      throw new VoiceProviderError("provider_unavailable")
  }
  return {
    async transcribe(pcm, signal) {
      admit()
      if (signal.aborted) throw new VoiceProviderError("interrupted")
      const body = transcriptionRequest(pcm)
      const owner = new NetworkOwner(settings.asrUrl, settings)
      let rejectStopped: (error: VoiceProviderError) => void = () => {}
      const stopped = new Promise<never>((_resolve, reject) => {
        rejectStopped = reject
      })
      const aborted = () => rejectStopped(new VoiceProviderError("interrupted"))
      const job = {
        close: async () => {
          aborted()
          await owner.close()
        },
      }
      jobs.add(job)
      signal.addEventListener("abort", aborted, { once: true })
      const timer = setTimeout(
        () => rejectStopped(new VoiceProviderError("timeout")),
        settings.transcriptionMs
      )
      let transcript: string | undefined
      let failure: VoiceProviderError | undefined
      try {
        if (signal.aborted || closed) aborted()
        const value = await Promise.race([owner.post(apiKey, body), stopped])
        if (signal.aborted || closed)
          throw new VoiceProviderError("interrupted")
        transcript = transcriptionResult(value)
      } catch (error) {
        failure =
          error instanceof VoiceProviderError
            ? error
            : new VoiceProviderError("provider_error")
      } finally {
        clearTimeout(timer)
        signal.removeEventListener("abort", aborted)
      }
      // An unjoined owner remains in the set; provider shutdown must report it.
      try {
        await owner.close()
        jobs.delete(job)
      } catch {
        failure = new VoiceProviderError("provider_error")
      }
      if (!failure && (signal.aborted || closed))
        failure = new VoiceProviderError("interrupted")
      if (failure) throw failure
      if (transcript === undefined)
        throw new VoiceProviderError("provider_error")
      return transcript
    },
    openResponse(options) {
      admit()
      contextTurns(options.context)
      const owner = new NetworkOwner(settings.liveUrl, settings)
      const response = openLiveResponse({
        ...options,
        apiKey,
        owner,
        settings,
        released: () => jobs.delete(response),
      })
      jobs.add(response)
      return response
    },
    close() {
      closed = true
      return (closing ??= (async () => {
        const results = await Promise.allSettled(
          [...jobs].map((job) => job.close())
        )
        if (results.some((result) => result.status === "rejected") || jobs.size)
          throw new VoiceProviderError("provider_error")
      })())
    },
  }
}
