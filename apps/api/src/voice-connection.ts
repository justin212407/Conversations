import WebSocket, { type RawData } from "ws"
import { isUtf8 } from "node:buffer"
import { randomUUID } from "node:crypto"
import {
  ConversationConflict,
  type ConversationStore,
} from "@conversations/database"
import {
  defaultDiagnosticFailure,
  type DiagnosticFailure,
  type Diagnostics,
  type VoiceConfig,
  type DiagnosticStage,
} from "@conversations/service-runtime"
import {
  VOICE_LIMITS,
  decodeVoiceFrame,
  encodeVoiceFrame,
  voiceClientControlSchema,
  voiceServerControlSchema,
  type VoiceActivity,
  type VoiceSession,
  type VoiceServerControl,
  type GenerationFailure,
  type RequestCorrelation,
} from "@conversations/shared"
import {
  VoiceProviderError,
  type VoiceProvider,
  type VoiceResponse,
  type VoiceOutput,
} from "@conversations/voice-provider"
import type { VoiceGrant } from "./voice-grants.js"

export function voiceFailure(error: unknown): GenerationFailure {
  if (error instanceof VoiceProviderError) return error.code
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "INPUT_LIMIT_EXCEEDED"
  )
    return "context_limit"
  return "provider_error"
}
/** Provider classification overrides generic diagnostics only for known cases. */
export function voiceDiagnosticFailure(
  error: unknown
): DiagnosticFailure | undefined {
  if (error instanceof VoiceProviderError) return error.code
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "INPUT_LIMIT_EXCEEDED"
  )
    return "context_limit"
  return undefined
}

/** A timeout reports failed joining; the original work remains explicitly owned. */
export async function joined<T>(
  work: Promise<T>,
  milliseconds = 2000
): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new VoiceProviderError("timeout")),
          milliseconds
        )
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

interface ActivityOwner {
  activity: VoiceActivity
  generation: number
  controller: AbortController
  provider: VoiceProvider
  response?: VoiceResponse
  cancelled: boolean
  inputEnded: boolean
  inputSequence: number
  inputBytes: number
  pcm: Uint8Array[]
  outputSequence: number
  outputBytes: number
  userCommitted: boolean
  heldOutput: Uint8Array[]
  heldBytes: number
  heldCaption?: string
  heldCaptionBytes: number
  sealed: boolean
  boundarySent: boolean
  acknowledged: boolean
  tasks: Set<Promise<void>>
  inputTimer?: NodeJS.Timeout
  ackTimer?: NodeJS.Timeout
  liveSpan?: ReturnType<Diagnostics["start"]>
  liveFailure?: GenerationFailure
  correlation?: RequestCorrelation
  lifecycle?: ReturnType<Diagnostics["start"]>
  failure?: DiagnosticFailure
}

export class VoiceConnection {
  private current: ActivityOwner | undefined
  private generation = 0
  private closing = false
  private finishing: Promise<void> | undefined
  private settlementReceipt:
    | {
        status: "ended" | "failed" | "interrupted"
        failureCode?: GenerationFailure
      }
    | undefined
  private settlementRecovery: Promise<void> | undefined
  private serial: Promise<void> = Promise.resolve()
  private queuedBytes = 0
  private queuedItems = 0
  private requests = new Map<
    string,
    { generation: number; registered: boolean }
  >()
  private checkWork: Promise<void> | undefined
  private alive = true
  private counted = true
  private readonly transportClosed: Promise<void>
  private readonly checkTimer: NodeJS.Timeout
  private readonly heartbeatTimer: NodeJS.Timeout
  private readonly expiryTimer: NodeJS.Timeout

  constructor(
    private readonly options: {
      socket: WebSocket
      store: ConversationStore
      providerFactory(): VoiceProvider
      grant: VoiceGrant
      token: string
      session: VoiceSession
      config: VoiceConfig
      verify(): Promise<VoiceSession>
      released(): void
      diagnostics?: Diagnostics
    }
  ) {
    const { socket, grant, config } = options
    this.transportClosed = new Promise((resolve) =>
      socket.once("close", () => {
        this.uncount()
        resolve()
        if (!this.closing) this.scheduleFinish("interrupted", "interrupted")
      })
    )
    socket.on("error", () =>
      this.scheduleFinish("interrupted", "provider_unavailable")
    )
    socket.on("pong", () => {
      this.alive = true
    })
    socket.on("message", this.receive)
    this.checkTimer = setInterval(() => this.check(), config.accessCheckMs)
    this.heartbeatTimer = setInterval(() => {
      if (this.closing) return
      if (!this.alive) {
        this.scheduleFinish("interrupted", "interrupted")
        return
      }
      this.alive = false
      if (socket.readyState === WebSocket.OPEN)
        socket.ping(undefined, undefined, (error) => {
          if (error) this.scheduleFinish("interrupted", "provider_unavailable")
        })
    }, config.heartbeatMs)
    this.expiryTimer = setTimeout(
      () => this.scheduleFinish("interrupted", "expired"),
      Math.max(0, grant.expiresAt - Date.now())
    )
    options.diagnostics?.connection(1)
    queueMicrotask(() => {
      try {
        this.send({
          version: 1,
          type: "session.ready",
          session: options.session,
        })
      } catch {
        this.scheduleFinish("interrupted", "provider_unavailable")
      }
    })
  }

  private uncount() {
    if (!this.counted) return
    this.counted = false
    this.options.diagnostics?.connection(-1)
  }
  private owner() {
    const g = this.options.grant
    return [
      g.accountId,
      g.conversationId,
      g.sessionId,
      this.options.token,
    ] as const
  }
  private identity(activity: ActivityOwner) {
    return [
      ...this.owner(),
      activity.activity.activityId,
      activity.activity.receiptId,
    ] as const
  }
  private active(activity: ActivityOwner) {
    return (
      !this.closing &&
      !activity.cancelled &&
      this.current === activity &&
      this.generation === activity.generation
    )
  }
  private send(value: VoiceServerControl | Uint8Array) {
    if (this.closing || this.options.socket.readyState !== WebSocket.OPEN)
      throw new VoiceProviderError("interrupted")
    const encoded =
      value instanceof Uint8Array
        ? value
        : JSON.stringify(voiceServerControlSchema.parse(value))
    const bytes =
      typeof encoded === "string"
        ? Buffer.byteLength(encoded)
        : encoded.byteLength
    if (
      bytes > VOICE_LIMITS.serverControlBytes ||
      this.options.socket.bufferedAmount + bytes > VOICE_LIMITS.bufferBytes
    )
      throw new VoiceProviderError("output_limit")
    this.options.socket.send(
      encoded,
      { binary: encoded instanceof Uint8Array },
      (error) => {
        if (error) this.scheduleFinish("interrupted", "provider_unavailable")
      }
    )
  }
  private cancel(activity: ActivityOwner | undefined) {
    if (!activity || activity.cancelled) return
    activity.cancelled = true
    clearTimeout(activity.inputTimer)
    clearTimeout(activity.ackTimer)
    activity.pcm = []
    activity.heldOutput = []
    activity.heldBytes = activity.heldCaptionBytes = 0
    activity.heldCaption = undefined
    activity.controller.abort()
  }
  private async joinActivity(
    activity: ActivityOwner | undefined,
    controlWork?: Promise<void>
  ) {
    if (!activity) return
    this.cancel(activity)
    try {
      const results = await joined(
        Promise.allSettled([
          activity.response?.close(),
          activity.provider.close(),
          ...activity.tasks,
        ])
      )
      if (results.some((result) => result.status === "rejected"))
        throw new VoiceProviderError("provider_error")
      // Stop can run while the already received playback acknowledgement is
      // committing. Record the activity outcome after that control work joins.
      if (controlWork) await controlWork
      activity.liveSpan?.finish("failed", activity.liveFailure ?? "interrupted")
      activity.lifecycle?.finish(
        activity.activity.status === "completed" ? "success" : "failed",
        activity.activity.status === "completed"
          ? "none"
          : (activity.failure ?? activity.liveFailure ?? "interrupted")
      )
    } catch (error) {
      activity.liveSpan?.finish("failed", voiceFailure(error))
      activity.lifecycle?.finish("failed", voiceFailure(error))
      throw error
    }
  }
  private track(activity: ActivityOwner, work: Promise<void>) {
    const observed = work.catch((error: unknown) => {
      activity.failure ??=
        this.activityDiagnosticFailure(activity, error) ??
        defaultDiagnosticFailure(error)
      if (this.active(activity))
        this.scheduleFinish("failed", voiceFailure(error))
    })
    activity.tasks.add(observed)
    void observed.finally(() => activity.tasks.delete(observed))
  }
  private cancelledAbort(activity: ActivityOwner, error: unknown): boolean {
    return (
      activity.cancelled &&
      activity.controller.signal.aborted &&
      !!error &&
      typeof error === "object" &&
      "name" in error &&
      error.name === "AbortError"
    )
  }
  private activityFailure(
    activity: ActivityOwner,
    error: unknown
  ): GenerationFailure {
    if (this.cancelledAbort(activity, error)) return "interrupted"
    return voiceFailure(error)
  }
  private activityDiagnosticFailure(
    activity: ActivityOwner,
    error: unknown
  ): DiagnosticFailure | undefined {
    if (this.cancelledAbort(activity, error)) return "interrupted"
    return voiceDiagnosticFailure(error)
  }
  private progress(activity: ActivityOwner) {
    if (!this.active(activity)) return
    if (activity.activity.status === "completed") {
      clearTimeout(activity.ackTimer)
      activity.lifecycle?.finish()
    }
    this.send({
      version: 1,
      type: "activity.state",
      activity: activity.activity,
      state:
        activity.activity.status === "completed"
          ? "listening"
          : activity.userCommitted &&
              activity.outputSequence > 0 &&
              !activity.acknowledged
            ? "speaking"
            : "transcribing",
    })
  }
  private finalize<T>(
    activity: ActivityOwner,
    work: (correlation?: RequestCorrelation) => Promise<T>,
    stage: DiagnosticStage = "voice.finalize"
  ): Promise<T> {
    return this.options.diagnostics
      ? this.options.diagnostics.run(
          stage,
          {
            conversationId: this.options.grant.conversationId,
            operationId: this.options.grant.sessionId,
            messageId: activity.activity.assistantMessageId,
            requestId: activity.correlation?.requestId,
          },
          (span) =>
            work(
              span.correlation(activity.correlation?.requestId ?? randomUUID())
            ),
          activity.correlation,
          voiceDiagnosticFailure
        )
      : work(activity.correlation)
  }
  private output(activity: ActivityOwner, output: VoiceOutput) {
    if (!this.active(activity)) return
    if (!activity.inputEnded) throw new VoiceProviderError("provider_error")
    if (output.type === "audio") {
      if (output.frame !== activity.outputSequence + 1)
        throw new VoiceProviderError("provider_error")
      const frame = encodeVoiceFrame(
        {
          activityId: activity.activity.activityId,
          sequence: output.frame,
          pcm: output.pcm,
        },
        "output"
      )
      if (
        activity.outputBytes + output.pcm.byteLength >
        VOICE_LIMITS.bufferBytes
      )
        throw new VoiceProviderError("output_limit")
      if (activity.userCommitted) this.send(frame)
      else {
        const cost = frame.byteLength + 128
        if (
          activity.heldOutput.length +
            (activity.heldCaption === undefined ? 0 : 1) >=
            4096 ||
          activity.heldBytes + activity.heldCaptionBytes + cost >
            VOICE_LIMITS.bufferBytes
        )
          throw new VoiceProviderError("output_limit")
        // encodeVoiceFrame owns a copy, including its activity/sequence header.
        activity.heldOutput.push(frame)
        activity.heldBytes += cost
      }
      activity.outputSequence = output.frame
      activity.outputBytes += output.pcm.byteLength
      if (activity.outputSequence === 1) this.progress(activity)
    } else if (output.type === "transcript") {
      const caption: VoiceServerControl = {
        version: 1,
        type: "output.caption",
        activityId: activity.activity.activityId,
        content: output.content,
      }
      if (activity.userCommitted) this.send(caption)
      else {
        voiceServerControlSchema.parse(caption)
        const cost = Buffer.byteLength(output.content) + 128
        if (
          activity.heldOutput.length >= 4096 ||
          activity.heldBytes + cost > VOICE_LIMITS.bufferBytes
        )
          throw new VoiceProviderError("output_limit")
        activity.heldCaption = output.content
        activity.heldCaptionBytes = cost
      }
    } else throw new VoiceProviderError("provider_error")
  }

  /** A browser may hear a response only after its authoritative user is durable. */
  private releaseOutput(activity: ActivityOwner) {
    if (!this.active(activity) || !activity.userCommitted) return
    for (const frame of activity.heldOutput) this.send(frame)
    activity.heldOutput = []
    activity.heldBytes = 0
    if (activity.heldCaption !== undefined) {
      this.send({
        version: 1,
        type: "output.caption",
        activityId: activity.activity.activityId,
        content: activity.heldCaption,
      })
      activity.heldCaption = undefined
      activity.heldCaptionBytes = 0
    }
    if (activity.sealed && !activity.boundarySent) {
      this.send({
        version: 1,
        type: "response.end",
        activityId: activity.activity.activityId,
        lastFrame: activity.outputSequence,
      })
      activity.boundarySent = true
      activity.ackTimer = setTimeout(
        () => this.scheduleFinish("interrupted", "timeout"),
        VOICE_LIMITS.playbackAckMs
      )
    }
  }

  private readonly receive = (raw: RawData, binary: boolean) => {
    if (this.closing) return
    try {
      const bytes = Array.isArray(raw)
        ? Buffer.concat(raw)
        : Buffer.from(raw as ArrayBuffer)
      if (
        bytes.byteLength >
        (binary
          ? VOICE_LIMITS.frameHeaderBytes + VOICE_LIMITS.inputFrameBytes
          : VOICE_LIMITS.clientControlBytes)
      )
        throw new VoiceProviderError("output_limit")
      const control = binary
        ? undefined
        : isUtf8(bytes)
          ? voiceClientControlSchema.parse(JSON.parse(bytes.toString("utf8")))
          : undefined
      if (!binary && !control) throw new VoiceProviderError("provider_error")
      if (control?.type === "activity.start")
        control.clientRequestId = control.clientRequestId.toLowerCase()
      if (control && "activityId" in control)
        control.activityId = control.activityId.toLowerCase()
      if (control?.type === "playback.finished") {
        control.sessionId = control.sessionId.toLowerCase()
        if (!this.current?.boundarySent)
          throw new VoiceProviderError("provider_error")
      }
      if (control?.type === "session.stop") {
        this.scheduleFinish("ended")
        return
      }
      if (control?.type === "activity.start") {
        const known = this.requests.get(control.clientRequestId)
        if (
          !known ||
          (!known.registered && known.generation !== this.generation)
        ) {
          if (!known && this.requests.size >= 4096)
            throw new VoiceProviderError("output_limit")
          this.generation++
          this.requests.set(control.clientRequestId, {
            generation: this.generation,
            registered: false,
          })
          this.cancel(this.current)
        }
      }
      const generation = this.generation
      const cost = bytes.length + 128
      if (
        this.queuedItems + 1 > 4096 ||
        this.queuedBytes + cost > VOICE_LIMITS.bufferBytes
      )
        throw new VoiceProviderError("output_limit")
      this.queuedItems++
      this.queuedBytes += cost
      this.serial = this.serial
        .then(async () => {
          const playbackBeforeStop =
            control?.type === "playback.finished" &&
            this.closing &&
            this.current?.generation === generation &&
            this.generation === generation + 1
          if (
            (this.closing || generation !== this.generation) &&
            !playbackBeforeStop
          )
            return
          if (binary) this.audio(bytes)
          else if (control)
            await this.control(control, generation, playbackBeforeStop)
        })
        .catch((error: unknown) => {
          const activity = this.current
          if (activity)
            activity.failure ??=
              this.activityDiagnosticFailure(activity, error) ??
              defaultDiagnosticFailure(error)
          this.scheduleFinish("failed", voiceFailure(error))
        })
        .finally(() => {
          this.queuedItems--
          this.queuedBytes -= cost
        })
    } catch (error) {
      this.scheduleFinish("failed", voiceFailure(error))
    }
  }
  private audio(bytes: Uint8Array) {
    const frame = decodeVoiceFrame(bytes, "input")
    const activity = this.current
    if (
      !activity ||
      !this.active(activity) ||
      activity.inputEnded ||
      frame.activityId !== activity.activity.activityId ||
      frame.sequence !== activity.inputSequence + 1
    )
      throw new VoiceProviderError("provider_error")
    if (activity.inputBytes + frame.pcm.byteLength > VOICE_LIMITS.activityBytes)
      throw new VoiceProviderError("output_limit")
    // Bound retained chunk overhead as well as sample bytes.
    if (activity.pcm.length >= 4096)
      throw new VoiceProviderError("output_limit")
    activity.response!.pushAudio(frame.pcm)
    activity.inputBytes += frame.pcm.byteLength
    activity.inputSequence = frame.sequence
    activity.pcm.push(frame.pcm)
  }
  private async control(
    control: ReturnType<typeof voiceClientControlSchema.parse>,
    generation: number,
    playbackBeforeStop: boolean
  ) {
    if (control.type === "activity.start") {
      const previous = this.current
      const admitted = await this.options.store.voice.registerActivity(
        ...this.owner(),
        control.clientRequestId,
        this.options.grant.correlation
      )
      const request = this.requests.get(control.clientRequestId)
      if (request) request.registered = true
      if (this.closing || generation !== this.generation) return
      if (admitted.replayed) {
        this.send({
          version: 1,
          type: "activity.registered",
          activity: admitted.activity,
        })
        return
      }
      await this.joinActivity(previous)
      if (this.closing || generation !== this.generation) return
      const activity: ActivityOwner = {
        activity: admitted.activity,
        generation,
        controller: new AbortController(),
        cancelled: false,
        inputEnded: false,
        inputSequence: 0,
        inputBytes: 0,
        pcm: [],
        outputSequence: 0,
        outputBytes: 0,
        userCommitted: false,
        heldOutput: [],
        heldBytes: 0,
        heldCaptionBytes: 0,
        sealed: false,
        boundarySent: false,
        acknowledged: false,
        tasks: new Set(),
        provider: this.options.providerFactory(),
      }
      this.current = activity
      activity.lifecycle = this.options.diagnostics?.start(
        "voice.activity",
        {
          conversationId: this.options.grant.conversationId,
          operationId: this.options.grant.sessionId,
          messageId: activity.activity.assistantMessageId,
          requestId: this.options.grant.correlation?.requestId,
        },
        this.options.grant.correlation
      )
      activity.correlation =
        activity.lifecycle?.correlation(
          this.options.grant.correlation?.requestId ?? randomUUID()
        ) ?? this.options.grant.correlation
      activity.inputTimer = setTimeout(
        () => this.scheduleFinish("failed", "timeout"),
        VOICE_LIMITS.activityMs
      )
      activity.liveSpan = this.options.diagnostics?.start(
        "provider.generate",
        {
          conversationId: this.options.grant.conversationId,
          operationId: this.options.grant.sessionId,
          messageId: activity.activity.assistantMessageId,
          requestId: activity.correlation?.requestId,
        },
        activity.correlation
      )
      try {
        activity.response = activity.provider.openResponse({
          context: admitted.context,
          signal: activity.controller.signal,
          onOutput: (output) => this.output(activity, output),
        })
      } catch (error) {
        activity.liveFailure = voiceFailure(error)
        throw error
      }
      this.track(
        activity,
        activity.response.ready.catch((error: unknown) => {
          activity.liveFailure ??= this.activityFailure(activity, error)
          throw error
        })
      )
      this.track(
        activity,
        activity.response.result
          .then(async (result) => {
            if (!this.active(activity)) return
            if (
              !activity.inputEnded ||
              result.finalFrame !== activity.outputSequence ||
              !activity.outputBytes
            )
              throw new VoiceProviderError("provider_error")
            // A trusted result includes finality and joined provider socket cleanup.
            activity.liveSpan?.finish()
            activity.activity = await this.finalize(activity, (correlation) =>
              this.options.store.voice.sealResponse(
                ...this.identity(activity),
                {
                  content: result.transcript,
                  lastFrame: result.finalFrame,
                  audioBytes: activity.outputBytes,
                  generationComplete: true,
                  turnComplete: true,
                  interrupted: false,
                },
                correlation
              )
            )
            if (!this.active(activity)) return
            activity.sealed = true
            this.releaseOutput(activity)
            this.progress(activity)
          })
          .catch((error: unknown) => {
            activity.liveFailure ??= this.activityFailure(activity, error)
            throw error
          })
      )
      this.send({
        version: 1,
        type: "activity.registered",
        activity: activity.activity,
      })
      this.send({
        version: 1,
        type: "activity.state",
        activity: activity.activity,
        state: "listening",
      })
      return
    }
    const activity = this.current
    if (
      !activity ||
      (!this.active(activity) && !playbackBeforeStop) ||
      control.type === "session.stop" ||
      control.activityId !== activity.activity.activityId
    )
      throw new VoiceProviderError("provider_error")
    if (control.type === "activity.end") {
      if (activity.inputEnded || !activity.inputBytes)
        throw new VoiceProviderError("provider_error")
      activity.activity = await this.options.store.voice.endInput(
        ...this.identity(activity)
      )
      if (!this.active(activity)) return
      activity.inputEnded = true
      clearTimeout(activity.inputTimer)
      const pcm = Buffer.concat(activity.pcm)
      activity.pcm = []
      activity.response!.endInput()
      const { diagnostics, grant } = this.options
      const fields = {
        conversationId: grant.conversationId,
        operationId: grant.sessionId,
        messageId: activity.activity.userMessageId,
        requestId: activity.correlation?.requestId,
      }
      const classify = (error: unknown) =>
        this.activityDiagnosticFailure(activity, error)
      const transcribe = async () => {
        const requestTranscript = () =>
          activity.provider.transcribe(pcm, activity.controller.signal)
        const content = await (diagnostics
          ? diagnostics.run(
              "provider.transcribe",
              fields,
              requestTranscript,
              undefined,
              classify
            )
          : requestTranscript())
        if (!this.active(activity)) return
        const commitUser = (correlation = activity.correlation) =>
          this.options.store.voice.commitUser(
            ...this.identity(activity),
            content,
            correlation
          )
        activity.activity = await (diagnostics
          ? diagnostics.run(
              "voice.commit_user",
              fields,
              (span) =>
                commitUser(span.correlation(fields.requestId ?? randomUUID())),
              undefined,
              classify
            )
          : commitUser())
        if (!this.active(activity)) return
        activity.userCommitted = true
        this.releaseOutput(activity)
        this.progress(activity)
      }
      this.track(
        activity,
        diagnostics
          ? diagnostics.run(
              "voice.transcribe",
              fields,
              transcribe,
              activity.correlation,
              classify
            )
          : transcribe()
      )
      this.progress(activity)
    } else {
      if (
        control.sessionId !== this.options.grant.sessionId ||
        !activity.sealed ||
        !activity.boundarySent ||
        control.lastFrame !== activity.outputSequence
      )
        throw new VoiceProviderError("provider_error")
      activity.activity = await this.finalize(
        activity,
        (correlation) =>
          this.options.store.voice.acknowledgePlayback(
            ...this.identity(activity),
            control.lastFrame,
            correlation,
            this.options.grant.expiresAt
          ),
        "voice.playback"
      )
      if (!this.active(activity)) return
      activity.acknowledged = true
      clearTimeout(activity.ackTimer)
      this.progress(activity)
    }
  }
  private check() {
    if (this.closing || this.checkWork) return
    this.checkWork = (async () => {
      const session = await this.options.verify()
      if (this.closing) return
      if (session.status === "ending") this.scheduleFinish("ended")
      else if (session.status !== "active")
        this.scheduleFinish("interrupted", "expired")
    })()
      .catch(() => this.scheduleFinish("interrupted", "provider_unavailable"))
      .finally(() => {
        this.checkWork = undefined
      })
  }
  private scheduleFinish(
    status: "ended" | "failed" | "interrupted",
    failure?: GenerationFailure
  ) {
    void this.finish(status, failure).catch(() => {
      // finish owns its diagnostic outcome; its rejected promise remains
      // observable to Stop/close without counting the same attempt again.
    })
  }
  private async confirmSettlement(
    result: NonNullable<VoiceConnection["settlementReceipt"]>,
    correlation?: RequestCorrelation
  ) {
    const g = this.options.grant
    try {
      await this.options.store.voice.settle(
        ...this.owner(),
        result,
        correlation
      )
    } catch (error) {
      // Recovery may already have committed an immutable expiry result.
      if (!(error instanceof ConversationConflict)) throw error
      const state = await this.options.store.voice.get(
        g.accountId,
        g.conversationId,
        g.sessionId
      )
      if (!["ended", "failed", "interrupted"].includes(state.status))
        throw error
      await this.options.store.voice.settle(
        ...this.owner(),
        {
          status: state.status as "ended" | "failed" | "interrupted",
          failureCode: state.failureCode ?? undefined,
        },
        correlation
      )
    }
  }
  private releaseSettlement() {
    this.settlementReceipt = undefined
    // Existing callers retain their original failure; later Stop/close sees proof.
    this.finishing = Promise.resolve()
    this.options.released()
  }
  /** Retry only durable confirmation after every owned resource joined successfully. */
  recoverSettlement(): Promise<void> {
    if (this.settlementRecovery) return this.settlementRecovery
    const receipt = this.settlementReceipt
    if (!receipt) return Promise.resolve()
    const recover = async (correlation?: RequestCorrelation) => {
      const { accountId, conversationId, sessionId } = this.options.grant
      // The original ending transaction may have failed before recovery began.
      await this.options.store.voice.requestEnd(
        accountId,
        conversationId,
        sessionId,
        correlation
      )
      await this.confirmSettlement(receipt, correlation)
    }
    const requestId = randomUUID()
    this.settlementRecovery = (
      this.options.diagnostics
        ? this.options.diagnostics.run(
            "voice.end",
            {
              requestId,
              conversationId: this.options.grant.conversationId,
              operationId: this.options.grant.sessionId,
            },
            (span) => recover(span.correlation(requestId)),
            { requestId },
            voiceDiagnosticFailure
          )
        : recover()
    )
      .then(() => {
        this.releaseSettlement()
      })
      .finally(() => {
        this.settlementRecovery = undefined
      })
    return this.settlementRecovery
  }
  finish(
    status: "ended" | "failed" | "interrupted" = "ended",
    failureCode?: GenerationFailure
  ): Promise<void> {
    if (this.finishing) return this.finishing
    if (failureCode) {
      try {
        this.send({ version: 1, type: "session.failure", failureCode })
      } catch {
        /* closing already */
      }
    }
    this.closing = true
    this.generation++
    if (this.current && failureCode) this.current.failure ??= failureCode
    this.cancel(this.current)
    clearInterval(this.checkTimer)
    clearInterval(this.heartbeatTimer)
    clearTimeout(this.expiryTimer)
    this.options.socket.off("message", this.receive)
    if (this.options.socket.readyState === WebSocket.OPEN)
      this.options.socket.close(status === "ended" ? 1000 : 1011)
    const cleanup = this.options.diagnostics?.start(
      "voice.end",
      {
        conversationId: this.options.grant.conversationId,
        operationId: this.options.grant.sessionId,
        requestId: this.options.grant.correlation?.requestId,
      },
      this.options.grant.correlation
    )
    const correlation =
      cleanup?.correlation(
        this.options.grant.correlation?.requestId ?? randomUUID()
      ) ?? this.options.grant.correlation
    this.finishing = (async () => {
      const ending = this.options.store.voice.requestEnd(
        ...(this.owner().slice(0, 3) as [string, string, string]),
        correlation
      )
      let terminate: NodeJS.Timeout | undefined
      try {
        terminate = setTimeout(() => this.options.socket.terminate(), 100)
        const controlWork = this.serial
        const resources = Promise.allSettled([
          controlWork,
          this.checkWork,
          this.joinActivity(this.current, controlWork),
          this.transportClosed,
        ])
        const [resourceResult, endingResult] = await Promise.allSettled([
          joined(resources),
          ending,
        ])
        const receipt = { status, failureCode }
        if (
          resourceResult.status === "rejected" ||
          resourceResult.value.some((result) => result.status === "rejected")
        ) {
          // The bounded wait can expire before an in-flight check or control
          // task settles. Retain its original join and publish a receipt only
          // after all resource cleanup succeeds. The sweep retries only storage.
          if (resourceResult.status === "rejected")
            void resources.then((results) => {
              if (results.every((result) => result.status === "fulfilled"))
                this.settlementReceipt = receipt
            })
          throw new VoiceProviderError("provider_error")
        }
        try {
          if (endingResult.status === "rejected") throw endingResult.reason
          await this.confirmSettlement(receipt, correlation)
        } catch (error) {
          // Only persistence remains: retrying this receipt cannot reopen owned I/O.
          this.settlementReceipt = receipt
          throw error
        }
        this.releaseSettlement()
        cleanup?.finish()
      } catch (error) {
        cleanup?.finish(
          "failed",
          voiceDiagnosticFailure(error) ?? defaultDiagnosticFailure(error)
        )
        throw error
      } finally {
        clearTimeout(terminate)
        this.uncount()
      }
    })()
    return this.finishing
  }
}
