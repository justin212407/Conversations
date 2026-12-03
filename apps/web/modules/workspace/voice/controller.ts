import {
  VOICE_LIMITS,
  decodeVoiceFrame,
  encodeVoiceFrame,
  voiceServerControlSchema,
  type VoiceSession,
  type VoiceActivity,
  type OperationAdmission,
} from "@conversations/shared"
import { WorkspaceError, userError, type WorkspaceVoiceApi } from "../api"
import { type PendingIntent, pendingRequests } from "../pending"
import { openVoiceAudio, type OpenVoiceAudio, type VoiceAudio } from "./audio"
import type { SpeechEvent } from "./input"
import {
  documentVoiceMediaOwner,
  MEDIA_BUSY,
  MEDIA_CLEANUP_FAILURE,
  type VoiceMediaOwner,
  type VoiceMediaLease,
} from "./ownership"

type VoiceIntent = Extract<PendingIntent, { kind: "voice" }>
export type VoiceState = {
  phase:
    | "idle"
    | "permission"
    | "starting"
    | "listening"
    | "transcribing"
    | "speaking"
    | "ending"
    | "interrupted"
    | "failed"
    | "uncertain"
  sessionId: string | null
  session: VoiceSession | null
  intent: VoiceIntent | null
  caption: string
  error: string | null
  permissionPending: boolean
  checking: boolean
  cleanupPending: boolean
  cleanupFailed: boolean
}
export const initialVoiceState = (): VoiceState => ({
  phase: "idle",
  sessionId: null,
  session: null,
  intent: null,
  caption: "",
  error: null,
  permissionPending: false,
  checking: false,
  cleanupPending: false,
  cleanupFailed: false,
})
const terminal = (s: VoiceSession) =>
  ["ended", "failed", "interrupted"].includes(s.status)
export const voiceBusy = (s: VoiceState) =>
  !!s.intent ||
  !!s.sessionId ||
  [
    "permission",
    "starting",
    "listening",
    "transcribing",
    "speaking",
    "ending",
    "uncertain",
  ].includes(s.phase)

export interface VoiceSocket {
  send(value: string | Uint8Array): void
  close(): Promise<void>
}
export type ConnectVoiceSocket = (
  url: string,
  callbacks: {
    message(value: unknown): void
    closed(): void
    failed(): void
  }
) => VoiceSocket

export const connectVoiceSocket: ConnectVoiceSocket = (url, callbacks) => {
  const socket = new WebSocket(url)
  socket.binaryType = "arraybuffer"
  let closing: Promise<void> | undefined
  const closed = new Promise<void>((resolve) => {
    socket.onclose = () => {
      resolve()
      callbacks.closed()
    }
  })
  socket.onmessage = (event) => callbacks.message(event.data)
  socket.onerror = () => callbacks.failed()
  socket.onopen = () => {
    if (closing) socket.close()
  }
  return {
    send(value) {
      const bytes =
        typeof value === "string"
          ? new TextEncoder().encode(value).length
          : value.byteLength
      if (
        socket.readyState !== WebSocket.OPEN ||
        socket.bufferedAmount + bytes > VOICE_LIMITS.bufferBytes
      )
        throw new Error("Voice transport unavailable")
      socket.send(value)
    },
    close() {
      if (closing) return closing
      try {
        socket.close()
      } catch {
        /* Close event remains owned. */
      }
      closing = closed.finally(() => {
        if (socket.readyState === WebSocket.CLOSED) {
          socket.onmessage = socket.onerror = socket.onclose = null
          socket.onopen = null
        }
      })
      return closing
    },
  }
}
type Activity = {
  requestId: string
  receipt?: VoiceActivity
  input: Uint8Array[]
  bytes: number
  sequence: number
  ended: boolean
  outputFrame: number
  outputBytes: number
  responseEnded: boolean
  acknowledged: boolean
}
type Run = {
  lease: VoiceMediaLease
  abort: AbortController
  closing: boolean
  joined: boolean
  audio?: VoiceAudio
  socket?: VoiceSocket
  activity?: Activity
  intent?: VoiceIntent
  localClose?: Promise<void>
  setupTimer?: ReturnType<typeof setTimeout>
  expiryTimer?: ReturnType<typeof setTimeout>
  removeLifecycle?: () => void
}

/** Owns one selected account/conversation. It never reconnects recording implicitly. */
export function createVoiceController(options: {
  accountId: string
  conversationId: string
  api: WorkspaceVoiceApi
  pending: ReturnType<typeof pendingRequests>
  intent: VoiceIntent | null
  onChange(state: VoiceState): void
  openAudio?: OpenVoiceAudio
  connectSocket?: ConnectVoiceSocket
  uuid?: () => string
  mediaOwner?: VoiceMediaOwner
  lifecycle?: Pick<EventTarget, "addEventListener" | "removeEventListener">
}) {
  let state: VoiceState = {
      ...initialVoiceState(),
      intent: options.intent,
      phase: options.intent ? ("uncertain" as const) : ("idle" as const),
    },
    disposed = false,
    opening = false,
    run: Run | undefined,
    failure: string | null = null,
    poll: ReturnType<typeof setTimeout> | undefined,
    ending: { id: string; promise: Promise<void> } | undefined
  const uuid = options.uuid ?? (() => crypto.randomUUID())
  const media = options.mediaOwner ?? documentVoiceMediaOwner()
  const lifecycle =
    options.lifecycle ??
    (typeof globalThis.addEventListener === "function" ? globalThis : undefined)
  function mediaState(value: VoiceState): VoiceState {
    const phase = media.snapshot()
    const owns = media.owns(run?.lease)
    const pending =
      phase === "closing" ||
      ((phase === "opening" || phase === "active") && !owns)
    const failed = phase === "failed"
    const blocked = failed
      ? MEDIA_CLEANUP_FAILURE
      : pending && !owns
        ? MEDIA_BUSY
        : null
    return {
      ...value,
      cleanupPending: pending,
      cleanupFailed: failed,
      error:
        blocked ??
        (value.error === MEDIA_CLEANUP_FAILURE || value.error === MEDIA_BUSY
          ? failure
          : value.error),
    }
  }
  function emit(patch: Partial<VoiceState>) {
    state = mediaState({ ...state, ...patch })
    if (!disposed) options.onChange(state)
  }
  const unsubscribeMedia = media.subscribe(() => emit({}))
  state = mediaState(state)
  function active(owner: Run) {
    return !disposed && run === owner && !owner.closing
  }
  function clearIntent(requestId = state.intent?.clientRequestId) {
    if (!requestId) return
    try {
      options.pending.clear(
        options.accountId,
        options.conversationId,
        requestId
      )
    } catch {
      /* An acknowledged UUID is safe to reconcile again after reload. */
    }
    if (state.intent?.clientRequestId === requestId) emit({ intent: null })
  }
  function closeLocal(owner: Run) {
    if (owner.localClose) return owner.localClose
    owner.closing = true
    owner.joined = false
    clearTimeout(owner.setupTimer)
    clearTimeout(owner.expiryTimer)
    owner.removeLifecycle?.()
    owner.removeLifecycle = undefined
    owner.activity = undefined
    owner.audio?.capture(false)
    owner.audio?.interrupt()
    owner.abort.abort()
    owner.localClose = owner.lease.close()
    void owner.localClose.catch(() => {})
    return owner.localClose
  }
  function pollStatus() {
    clearTimeout(poll)
    if (
      disposed ||
      !state.sessionId ||
      (state.session &&
        Date.now() > Date.parse(state.session.expiresAt) + 10000)
    )
      return
    const id = state.sessionId
    poll = setTimeout(() => {
      if (state.sessionId === id) void check()
    }, 1000)
  }
  function accept(session: VoiceSession) {
    if (
      session.conversationId !== options.conversationId ||
      session.operationId !== session.sessionId ||
      (state.sessionId && state.sessionId !== session.sessionId)
    )
      throw new Error("Invalid owned voice session")
    // Terminal state dominates older responses from overlapping status/admission.
    if (
      state.session?.sessionId === session.sessionId &&
      terminal(state.session)
    )
      return
    if (terminal(session)) {
      if (run) void closeLocal(run).catch(() => {})
      clearTimeout(poll)
      emit({
        session,
        sessionId: null,
        caption: "",
        error: failure,
        phase: failure
          ? "failed"
          : session.status === "ended"
            ? "idle"
            : "interrupted",
      })
    } else emit({ session, sessionId: session.sessionId })
  }
  async function endKnown() {
    const id = state.sessionId
    if (!id) return
    if (ending?.id === id) return ending.promise
    const owner = run
    const action = { id, promise: Promise.resolve() }
    ending = action
    action.promise = Promise.resolve().then(async () => {
      try {
        const session = await options.api.end(options.conversationId, id)
        if (run === owner && !disposed) accept(session)
      } catch {
        if (run === owner && !disposed)
          emit({
            phase: "ending",
            error:
              "Recording stopped. Voice shutdown is not confirmed; check its status.",
          })
      } finally {
        if (ending === action) ending = undefined
        if (run === owner && state.sessionId) pollStatus()
      }
    })
    return action.promise
  }
  function stop(error: string | null = null) {
    if (error) failure = error
    clearTimeout(poll)
    if (run) void closeLocal(run).catch(() => {})
    emit({
      caption: "",
      error: failure,
      phase:
        state.sessionId || state.intent ? "ending" : error ? "failed" : "idle",
    })
    void endKnown()
  }
  function send(owner: Run, value: object | Uint8Array) {
    if (!active(owner) || !owner.joined || !owner.socket)
      throw new Error("Voice transport unavailable")
    owner.socket.send(
      value instanceof Uint8Array
        ? value
        : JSON.stringify({ version: 1, ...value })
    )
  }
  function flush(owner: Run, activity: Activity) {
    if (!activity.receipt) return
    for (const pcm of activity.input)
      send(
        owner,
        encodeVoiceFrame(
          {
            activityId: activity.receipt.activityId,
            sequence: ++activity.sequence,
            pcm,
          },
          "input"
        )
      )
    activity.input = []
    if (activity.ended)
      send(owner, {
        type: "activity.end",
        activityId: activity.receipt.activityId,
      })
  }
  function speech(owner: Run, event: SpeechEvent) {
    if (!active(owner) || !owner.joined) return
    try {
      if (event.type === "limit") throw new Error("Voice input limit")
      if (event.type === "start") {
        // Synchronous: old playback and its acknowledgement die before admission.
        owner.audio?.interrupt()
        owner.activity = {
          requestId: uuid(),
          input: [],
          bytes: 0,
          sequence: 0,
          ended: false,
          outputFrame: 0,
          outputBytes: 0,
          responseEnded: false,
          acknowledged: false,
        }
        emit({ phase: "listening", caption: "", error: null })
        send(owner, {
          type: "activity.start",
          clientRequestId: owner.activity.requestId,
        })
      } else {
        const activity = owner.activity
        if (!activity || activity.ended) throw new Error("Voice input phase")
        if (event.type === "audio") {
          if (
            !event.pcm.byteLength ||
            event.pcm.byteLength % 2 ||
            event.pcm.byteLength > VOICE_LIMITS.inputFrameBytes ||
            activity.bytes + event.pcm.byteLength >
              VOICE_LIMITS.activityBytes ||
            activity.input.length >= 4096
          )
            throw new Error("Voice input limit")
          activity.bytes += event.pcm.byteLength
          activity.input.push(event.pcm.slice())
          if (activity.receipt) flush(owner, activity)
        } else {
          activity.ended = true
          flush(owner, activity)
          emit({ phase: "transcribing" })
        }
      }
    } catch {
      stop(
        event.type === "limit"
          ? "Speech exceeded 30 seconds. Stop and start voice again."
          : "Voice audio could not continue. Check the session, then start again."
      )
    }
  }
  function receive(owner: Run, raw: unknown) {
    if (!active(owner)) return
    try {
      if (raw instanceof ArrayBuffer) {
        if (!owner.joined) throw new Error("Voice not joined")
        const frame = decodeVoiceFrame(new Uint8Array(raw), "output")
        const activity = owner.activity
        if (
          !activity?.receipt ||
          frame.activityId !== activity.receipt.activityId
        )
          return
        if (
          activity.responseEnded ||
          frame.sequence !== activity.outputFrame + 1 ||
          activity.outputBytes + frame.pcm.byteLength > VOICE_LIMITS.bufferBytes
        )
          throw new Error("Invalid voice output")
        activity.outputFrame = frame.sequence
        activity.outputBytes += frame.pcm.byteLength
        owner.audio!.play(frame.pcm, frame.sequence)
        emit({ phase: "speaking" })
        return
      }
      if (
        typeof raw !== "string" ||
        new TextEncoder().encode(raw).byteLength >
          VOICE_LIMITS.serverControlBytes
      )
        throw new Error("Invalid voice control")
      const control = voiceServerControlSchema.parse(JSON.parse(raw))
      if (control.type === "session.ready") {
        if (
          owner.joined ||
          !state.sessionId ||
          control.session.sessionId !== state.sessionId ||
          control.session.status !== "active"
        )
          throw new Error("Invalid voice join")
        accept(control.session)
        owner.joined = true
        clearTimeout(owner.setupTimer)
        owner.audio!.capture(true)
        emit({ phase: "listening" })
      } else if (control.type === "session.state") {
        accept(control.session)
        if (control.session.status === "ending") stop()
      } else if (control.type === "session.failure")
        stop(failureText(control.failureCode))
      else {
        if (!owner.joined) throw new Error("Voice not joined")
        const activity = owner.activity
        if (!activity) return
        if (control.type === "activity.registered") {
          if (control.activity.clientRequestId !== activity.requestId) return
          if (activity.receipt) throw new Error("Duplicate activity receipt")
          activity.receipt = control.activity
          flush(owner, activity)
        } else {
          const id =
            "activity" in control
              ? control.activity.activityId
              : control.activityId
          if (id !== activity.receipt?.activityId) return
          if (control.type === "output.caption")
            emit({ caption: control.content })
          else if (control.type === "activity.state") {
            if (
              control.activity.status === "failed" ||
              control.activity.status === "interrupted"
            ) {
              owner.audio!.interrupt()
              emit({ phase: "interrupted", caption: "" })
            } else
              emit({
                phase: control.state,
                ...(control.activity.status === "completed"
                  ? { caption: "" }
                  : {}),
              })
          } else if (control.type === "response.end") {
            if (
              !activity.ended ||
              activity.responseEnded ||
              !activity.outputFrame ||
              control.lastFrame !== activity.outputFrame
            )
              throw new Error("Invalid voice final frame")
            activity.responseEnded = true
            owner.audio!.finish(control.lastFrame, () => {
              if (
                !active(owner) ||
                owner.activity !== activity ||
                activity.acknowledged
              )
                return
              try {
                activity.acknowledged = true
                send(owner, {
                  type: "playback.finished",
                  sessionId: state.sessionId,
                  activityId: activity.receipt!.activityId,
                  lastFrame: control.lastFrame,
                })
                emit({ phase: "transcribing" })
              } catch {
                stop(
                  "Voice playback could not be confirmed. Check the session."
                )
              }
            })
          }
        }
      }
    } catch {
      stop(
        "Voice received an unsupported audio response. Check the session, then start again."
      )
    }
  }
  async function start() {
    if (
      disposed ||
      opening ||
      voiceBusy(state) ||
      state.cleanupPending ||
      state.cleanupFailed
    )
      return
    let lease: VoiceMediaLease
    try {
      lease = media.claim()
    } catch {
      emit({
        error:
          media.snapshot() === "failed" ? MEDIA_CLEANUP_FAILURE : MEDIA_BUSY,
      })
      return
    }
    const owner: Run = {
      lease,
      abort: new AbortController(),
      closing: false,
      joined: false,
    }
    failure = null
    run = owner
    opening = true
    const leaving = () => {
      if (active(owner)) stop()
    }
    lifecycle?.addEventListener("pagehide", leaving)
    owner.removeLifecycle = () =>
      lifecycle?.removeEventListener("pagehide", leaving)
    emit({
      ...initialVoiceState(),
      phase: "permission",
      permissionPending: true,
    })
    owner.setupTimer = setTimeout(() => {
      if (active(owner))
        stop(
          "Microphone setup timed out. Check your browser permission and try again."
        )
    }, VOICE_LIMITS.setupMs)
    try {
      const audio = await lease.acquire(() =>
        (options.openAudio ?? openVoiceAudio)({
          signal: owner.abort.signal,
          ownership: lease,
          onSpeech: (event) => speech(owner, event),
          onFailure: () => {
            if (active(owner))
              stop(
                "Microphone or playback stopped. Check the session, then start again."
              )
          },
        })
      )
      owner.audio = audio
      if (!active(owner)) {
        await lease.close().catch(() => {})
        return
      }
      opening = false
      emit({ permissionPending: false })
      const intent: VoiceIntent = { kind: "voice", clientRequestId: uuid() }
      owner.intent = intent
      try {
        options.pending.save(options.accountId, options.conversationId, intent)
      } catch {
        stop(
          "Your browser could not save voice start. Allow session storage before starting safely."
        )
        return
      }
      emit({ intent, phase: "starting" })
      const session = await options.api.start(
        options.conversationId,
        intent.clientRequestId
      )
      clearIntent(intent.clientRequestId)
      if (run !== owner || disposed) {
        await options.api
          .end(options.conversationId, session.sessionId)
          .catch(() => {})
        return
      }
      accept(session)
      if (!active(owner)) {
        await endKnown()
        return
      }
      if (terminal(session) || session.status !== "starting")
        throw new Error("Voice already attached")
      clearTimeout(owner.setupTimer)
      owner.setupTimer = setTimeout(
        () => {
          if (active(owner))
            stop(
              "Voice connection timed out. Check its status before starting again."
            )
        },
        Math.max(
          1,
          Math.min(
            VOICE_LIMITS.joinMs,
            Date.parse(session.joinExpiresAt) - Date.now()
          )
        )
      )
      owner.expiryTimer = setTimeout(
        () => {
          if (active(owner))
            stop("This voice session ended. Start again to continue.")
        },
        Math.max(0, Date.parse(session.expiresAt) - Date.now())
      )
      const ticket = await options.api.ticket(
        options.conversationId,
        session.sessionId
      )
      if (!active(owner)) return
      owner.socket = (options.connectSocket ?? connectVoiceSocket)(ticket.url, {
        message: (raw) => receive(owner, raw),
        closed: () => {
          if (active(owner))
            stop(
              "Voice connection was interrupted. Check its status before starting again."
            )
        },
        failed: () => {
          if (active(owner))
            stop(
              "Voice connection is unavailable. Check its status before starting again."
            )
        },
      })
      lease.own(owner.socket.close)
    } catch (error) {
      if (run !== owner || disposed) {
        if (
          owner.intent &&
          error instanceof WorkspaceError &&
          !error.uncertain &&
          ![401, 403, 404].includes(error.status)
        )
          clearIntent(owner.intent.clientRequestId)
        return
      }
      const uncertain =
        state.intent &&
        (!(error instanceof WorkspaceError) ||
          error.uncertain ||
          [401, 403, 404].includes(error.status))
      if (state.intent && !uncertain) clearIntent()
      if (!active(owner)) {
        if (!state.sessionId && !state.intent)
          emit({ phase: failure ? "failed" : "idle" })
        return
      }
      stop(
        state.intent
          ? "Voice start is not confirmed. Check voice to reconcile the same request."
          : error instanceof WorkspaceError
            ? userError(error)
            : "Microphone access or audio setup was unavailable. Text remains available."
      )
    } finally {
      if (run === owner) {
        opening = false
        emit({ permissionPending: false })
      }
    }
  }
  async function check() {
    if (disposed || state.checking) return
    emit({ checking: true })
    const owner = run,
      intent = state.intent,
      id = state.sessionId
    try {
      if (intent) {
        const session = await options.api.start(
          options.conversationId,
          intent.clientRequestId
        )
        clearIntent(intent.clientRequestId)
        if (run !== owner || disposed) {
          await options.api
            .end(options.conversationId, session.sessionId)
            .catch(() => {})
          return
        }
        accept(session)
      } else if (id) {
        const session = await options.api.status(options.conversationId, id)
        if (run !== owner || disposed) return
        accept(session)
      }
      if (state.sessionId && (!run || run.closing))
        emit({
          phase: state.session?.status === "ending" ? "ending" : "interrupted",
          error:
            "Recording is stopped. Stop this session before starting voice again.",
        })
      if (run?.closing && state.sessionId) await endKnown()
    } catch (error) {
      if (run !== owner || disposed) return
      if (
        intent &&
        error instanceof WorkspaceError &&
        !error.uncertain &&
        ![401, 403, 404].includes(error.status)
      ) {
        clearIntent(intent.clientRequestId)
        emit({
          phase: state.sessionId ? "ending" : "failed",
          error: userError(error),
        })
        return
      }
      emit({
        error:
          "Voice status is not confirmed. Check again when the service is available.",
      })
    } finally {
      if (run === owner && !disposed) {
        emit({ checking: false })
        if (state.sessionId && (state.phase === "ending" || run?.closing))
          pollStatus()
      }
    }
  }
  return {
    snapshot: () => state as VoiceState,
    start,
    stop: () => stop(),
    check,
    reconcile(operation: OperationAdmission | null) {
      if (run && !run.closing) return
      if (
        !disposed &&
        operation?.kind === "voice" &&
        !state.sessionId &&
        !state.session
      ) {
        emit({
          sessionId: operation.operationId,
          phase: "interrupted",
          error:
            "Recording is stopped. Check or stop the previous voice session.",
        })
        void check()
      }
    },
    close() {
      if (disposed) return
      stop()
      disposed = true
      unsubscribeMedia()
      clearTimeout(poll)
    },
  }
}
function failureText(code: string) {
  if (code === "context_limit")
    return "This conversation is too large for voice. Start a new conversation."
  if (code === "output_limit")
    return "Voice reached its audio limit. Check the session, then start again."
  if (code === "timeout" || code === "expired")
    return "Voice timed out. Check the session, then start again."
  return "Voice was interrupted or its free quota is unavailable. Check the session, then try again later."
}
export type VoiceController = ReturnType<typeof createVoiceController>
