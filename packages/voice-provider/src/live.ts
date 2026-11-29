import WebSocket, { type RawData } from "ws"
import { isUtf8 } from "node:buffer"
import { NetworkOwner, type TransportSettings } from "./transport.js"
import { boundedPcm, record } from "./transcription.js"
import {
  VoiceProviderError,
  voiceProviderLimits,
  type VoiceContextMessage,
  type VoiceOutput,
  type VoiceResponse,
  type VoiceFailureCode,
} from "./types.js"

export function contextTurns(context: readonly VoiceContextMessage[]) {
  if (
    !Array.isArray(context) ||
    context.length > voiceProviderLimits.contextMessages
  )
    throw new VoiceProviderError("context_limit")
  let length = 0
  return context.map((message) => {
    if (
      !message ||
      (message.role !== "user" && message.role !== "assistant") ||
      typeof message.content !== "string" ||
      !message.content.trim()
    )
      throw new VoiceProviderError("context_limit")
    length += [...message.content].length
    if (length > voiceProviderLimits.contextCharacters)
      throw new VoiceProviderError("context_limit")
    return {
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }
  })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: VoiceProviderError) => void
  const promise = new Promise<T>((accept, deny) => {
    resolve = accept
    reject = deny
  })
  // Consumers can attach ready/result at different times; retain rejection state
  // without emitting an unrelated process-level unhandled rejection.
  void promise.catch(() => {})
  return { promise, resolve, reject }
}

/** One fresh provider connection belongs to one already-registered activity. */
export function openLiveResponse(options: {
  apiKey: string
  context: readonly VoiceContextMessage[]
  signal: AbortSignal
  onOutput: (output: VoiceOutput) => void
  owner: NetworkOwner
  settings: TransportSettings
  released: () => void
}): VoiceResponse {
  const turns = contextTurns(options.context)
  const ready = deferred<void>()
  const result = deferred<{ transcript: string; finalFrame: number }>()
  let socket: WebSocket | undefined
  let state: "setup" | "receiving" | "responding" | "settling" | "closed" =
    "setup"
  let inputEnded = false
  let inputBytes = 0
  let outputBytes = 0
  let frame = 0
  let transcript = ""
  let generationComplete = false
  let turnComplete = false
  let interactionStatus: unknown
  let queued: Buffer[] = []
  let queuedBytes = 0
  let closing: Promise<void> | undefined
  let failureCode: VoiceFailureCode | undefined
  let responseTimer: NodeJS.Timeout | undefined

  const active = () => state !== "settling" && state !== "closed"
  const emit = (value: VoiceOutput) => {
    if (active()) options.onOutput(value)
  }
  const send = (value: unknown) => {
    if (
      !active() ||
      socket?.readyState !== WebSocket.OPEN ||
      socket.bufferedAmount > voiceProviderLimits.queueBytes
    )
      throw new VoiceProviderError("provider_error")
    const encoded = JSON.stringify(value)
    if (
      socket.bufferedAmount + Buffer.byteLength(encoded) >
      voiceProviderLimits.queueBytes
    )
      throw new VoiceProviderError("output_limit")
    socket.send(encoded, (error) => {
      if (error) void settle("provider_unavailable")
    })
  }
  const clear = () => {
    clearTimeout(setupTimer)
    clearTimeout(inputTimer)
    clearTimeout(responseTimer)
    queued = []
    queuedBytes = 0
  }
  const settle = (code?: VoiceFailureCode): Promise<void> => {
    if (code) failureCode ??= code
    if (closing) return closing
    state = "settling"
    clear()
    closing = (async () => {
      try {
        await options.owner.close(!code)
        options.released()
      } catch {
        failureCode = "provider_error"
      }
      options.signal.removeEventListener("abort", aborted)
      state = "closed"
      socket?.removeAllListeners("message")
      socket?.removeAllListeners("open")
      if (failureCode) {
        const failure = new VoiceProviderError(failureCode)
        ready.reject(failure)
        result.reject(failure)
      } else {
        ready.resolve()
        result.resolve({ transcript, finalFrame: frame })
      }
    })()
    return closing
  }
  const aborted = () => {
    void settle("interrupted")
  }
  const maybeComplete = () => {
    if (
      !generationComplete ||
      !turnComplete ||
      interactionStatus === "IN_PROGRESS"
    )
      return
    if (interactionStatus !== undefined && interactionStatus !== "IDLE")
      throw new VoiceProviderError("provider_error")
    if (!inputEnded || !frame || !transcript.trim())
      throw new VoiceProviderError("provider_error")
    void settle()
  }
  const inputFrame = (pcm: Buffer) =>
    send({
      realtimeInput: {
        audio: {
          mimeType: "audio/pcm;rate=16000",
          data: pcm.toString("base64"),
        },
      },
    })
  const finishInput = () => {
    state = "responding"
    send({ realtimeInput: { activityEnd: {} } })
  }
  const message = (data: RawData) => {
    if (!active()) return
    try {
      const bytes = Array.isArray(data)
        ? Buffer.concat(data)
        : Buffer.from(data as ArrayBuffer)
      if (bytes.byteLength > voiceProviderLimits.queueBytes)
        throw new VoiceProviderError("output_limit")
      if (!isUtf8(bytes)) throw new VoiceProviderError("provider_error")
      const envelope = record(JSON.parse(bytes.toString("utf8")))
      if (
        !envelope ||
        envelope.error !== undefined ||
        envelope.goAway !== undefined ||
        envelope.toolCall !== undefined ||
        envelope.toolCallCancellation !== undefined
      )
        throw new VoiceProviderError("provider_error")
      if (envelope.setupComplete !== undefined) {
        if (state !== "setup" || !record(envelope.setupComplete))
          throw new VoiceProviderError("provider_error")
        clearTimeout(setupTimer)
        send({ clientContent: { turns, turnComplete: true } })
        send({ realtimeInput: { activityStart: {} } })
        state = "receiving"
        for (const pcm of queued) inputFrame(pcm)
        queued = []
        queuedBytes = 0
        if (inputEnded) finishInput()
        ready.resolve()
      }
      if (envelope.serverContent !== undefined) {
        if (state === "setup") throw new VoiceProviderError("provider_error")
        const content = record(envelope.serverContent)
        if (
          !content ||
          (content.interrupted !== undefined &&
            typeof content.interrupted !== "boolean")
        )
          throw new VoiceProviderError("provider_error")
        if (content.interrupted === true)
          throw new VoiceProviderError("interrupted")
        if (content.modelTurn !== undefined) {
          if (!inputEnded || generationComplete)
            throw new VoiceProviderError("provider_error")
          const model = record(content.modelTurn)
          if (
            !model ||
            (model.role !== undefined && model.role !== "model") ||
            !Array.isArray(model.parts)
          )
            throw new VoiceProviderError("provider_error")
          for (const value of model.parts) {
            const part = record(value)
            const inline = record(part?.inlineData)
            if (
              !part ||
              !inline ||
              inline.mimeType !== "audio/pcm;rate=24000" ||
              typeof inline.data !== "string" ||
              inline.data.length > voiceProviderLimits.queueBytes * 2 ||
              !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
                inline.data
              )
            )
              throw new VoiceProviderError("provider_error")
            const pcm = Buffer.from(inline.data, "base64")
            if (
              !pcm.length ||
              pcm.length % 2 ||
              pcm.toString("base64") !== inline.data
            )
              throw new VoiceProviderError("provider_error")
            outputBytes += pcm.length
            if (outputBytes > voiceProviderLimits.queueBytes)
              throw new VoiceProviderError("output_limit")
            for (
              let offset = 0;
              offset < pcm.length;
              offset += voiceProviderLimits.outputFrameBytes
            ) {
              frame += 1
              emit({
                type: "audio",
                frame,
                pcm: Buffer.from(
                  pcm.subarray(
                    offset,
                    offset + voiceProviderLimits.outputFrameBytes
                  )
                ),
              })
            }
          }
        }
        if (content.outputTranscription !== undefined) {
          if (!inputEnded || generationComplete)
            throw new VoiceProviderError("provider_error")
          const transcription = record(content.outputTranscription)
          if (!transcription || typeof transcription.text !== "string")
            throw new VoiceProviderError("provider_error")
          transcript += transcription.text
          if ([...transcript].length > voiceProviderLimits.outputCharacters)
            throw new VoiceProviderError("output_limit")
          emit({ type: "transcript", content: transcript })
        }
        if (content.generationComplete !== undefined) {
          if (
            typeof content.generationComplete !== "boolean" ||
            (content.generationComplete && !inputEnded)
          )
            throw new VoiceProviderError("provider_error")
          if (content.generationComplete) generationComplete = true
        }
        if (content.turnComplete !== undefined) {
          if (
            typeof content.turnComplete !== "boolean" ||
            (content.turnComplete && !generationComplete)
          )
            throw new VoiceProviderError("provider_error")
          if (content.turnComplete) turnComplete = true
        }
        if (content.interactionStatus !== undefined)
          interactionStatus = content.interactionStatus
        maybeComplete()
      }
    } catch (error) {
      void settle(
        error instanceof VoiceProviderError ? error.code : "provider_error"
      )
    }
  }
  const setupTimer = setTimeout(
    () => void settle("timeout"),
    options.settings.setupMs
  )
  const inputTimer = setTimeout(
    () => void settle("timeout"),
    options.settings.inputMs
  )
  options.signal.addEventListener("abort", aborted, { once: true })
  try {
    if (options.signal.aborted) aborted()
    else {
      socket = options.owner.connect(options.apiKey)
      socket.once("open", () => {
        if (!active()) return
        try {
          send({
            setup: {
              model: "models/gemini-3.8-live",
              generationConfig: { responseModalities: ["AUDIO"] },
              historyConfig: { initialHistoryInClientContent: true },
              realtimeInputConfig: {
                automaticActivityDetection: { disabled: true },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
            },
          })
        } catch {
          void settle("provider_error")
        }
      })
      socket.on("message", message)
      socket.on("error", () => {
        if (active()) void settle("provider_unavailable")
      })
      socket.once("close", () => {
        if (active()) void settle("provider_unavailable")
      })
    }
  } catch {
    void settle("provider_unavailable")
  }

  return {
    ready: ready.promise,
    result: result.promise,
    pushAudio(value) {
      try {
        if (!active() || inputEnded) throw new VoiceProviderError("interrupted")
        const pcm = boundedPcm(value, voiceProviderLimits.inputFrameBytes)
        inputBytes += pcm.length
        if (inputBytes > voiceProviderLimits.inputBytes)
          throw new VoiceProviderError("output_limit")
        if (state === "setup") {
          // Count Buffer/object overhead and encoded wire envelopes as well as
          // PCM bytes; tiny hostile chunks cannot allocate an unbounded array.
          queuedBytes += Math.ceil(pcm.length / 3) * 4 + 128
          if (
            queued.length >= 4096 ||
            queuedBytes > voiceProviderLimits.queueBytes
          )
            throw new VoiceProviderError("output_limit")
          queued.push(pcm)
        } else inputFrame(pcm)
      } catch (error) {
        const failure =
          error instanceof VoiceProviderError
            ? error
            : new VoiceProviderError("provider_error")
        void settle(failure.code)
        throw failure
      }
    },
    endInput() {
      if (!active() || inputEnded || !inputBytes) {
        void settle("provider_error")
        throw new VoiceProviderError("provider_error")
      }
      inputEnded = true
      clearTimeout(inputTimer)
      responseTimer = setTimeout(
        () => void settle("timeout"),
        options.settings.responseMs
      )
      if (state !== "setup") {
        try {
          finishInput()
        } catch {
          void settle("provider_error")
          throw new VoiceProviderError("provider_error")
        }
      }
    },
    async close() {
      await settle("interrupted")
      // Unlike a safe application failure, failed resource joining is not success.
      await options.owner.close()
    },
  }
}
