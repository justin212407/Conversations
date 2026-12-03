import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import {
  encodeVoiceFrame,
  decodeVoiceFrame,
  type VoiceActivity,
  type VoiceSession,
} from "@conversations/shared"
import {
  WorkspaceError,
  type WorkspaceVoiceApi,
} from "../modules/workspace/api"
import {
  pendingRequests,
  type PendingIntent,
} from "../modules/workspace/pending"
import {
  createVoiceController,
  voiceBusy,
  type ConnectVoiceSocket,
} from "../modules/workspace/voice/controller"
import type {
  VoiceAudio,
  OpenVoiceAudio,
} from "../modules/workspace/voice/audio"
import type { SpeechEvent } from "../modules/workspace/voice/input"
import {
  createVoiceMediaOwner,
  type VoiceMediaOwner,
} from "../modules/workspace/voice/ownership"

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void
  const promise = new Promise<T>((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}
async function flush() {
  await new Promise<void>((r) => setImmediate(r))
}
function fixture(
  t: { after(fn: () => void): void },
  settings: {
    openAudio?: OpenVoiceAudio
    start?: WorkspaceVoiceApi["start"]
    end?: WorkspaceVoiceApi["end"]
    closeAudio?: () => Promise<void>
    closeSocket?: () => Promise<void>
    storageFailure?: boolean
    intent?: Extract<PendingIntent, { kind: "voice" }>
    mediaOwner?: VoiceMediaOwner
  } = {}
) {
  const accountId = randomUUID(),
    conversationId = randomUUID(),
    sessionId = randomUUID()
  const session: VoiceSession = {
    sessionId,
    operationId: sessionId,
    conversationId,
    status: "starting",
    joinExpiresAt: new Date(Date.now() + 30000).toISOString(),
    expiresAt: new Date(Date.now() + 300000).toISOString(),
    failureCode: null,
  }
  const values = new Map<string, string>()
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (settings.storageFailure) throw Error("PRIVATE_STORAGE")
      values.set(k, v)
    },
    removeItem: (k: string) => {
      values.delete(k)
    },
  }
  const pending = pendingRequests(() => storage)
  const target = new EventTarget(),
    lifecycleListeners = new Set<EventListenerOrEventListenerObject>()
  const lifecycle: Pick<
    EventTarget,
    "addEventListener" | "removeEventListener"
  > = {
    addEventListener(type, listener, options) {
      if (listener) lifecycleListeners.add(listener)
      target.addEventListener(type, listener, options)
    },
    removeEventListener(type, listener, options) {
      if (listener) lifecycleListeners.delete(listener)
      target.removeEventListener(type, listener, options)
    },
  }
  if (settings.intent) pending.save(accountId, conversationId, settings.intent)
  const sent: (string | Uint8Array)[] = [],
    played: number[] = [],
    starts: string[] = []
  let input: (event: SpeechEvent) => void = () => {},
    callbacks: Parameters<ConnectVoiceSocket>[1] | undefined,
    drain: (() => void) | undefined,
    permissionCalls = 0,
    closes = 0,
    interrupts = 0,
    socketCloses = 0,
    ends = 0,
    capture = false
  const audio: VoiceAudio = {
    capture(enabled) {
      capture = enabled
    },
    play(pcm, seq) {
      assert.equal(pcm.byteLength % 2, 0)
      played.push(seq)
    },
    finish(_frame, done) {
      drain = done
    },
    interrupt() {
      interrupts++
      drain = undefined
    },
    async close() {
      closes++
      await settings.closeAudio?.()
    },
  }
  const controller = createVoiceController({
    lifecycle,
    mediaOwner: settings.mediaOwner ?? createVoiceMediaOwner(),
    accountId,
    conversationId,
    pending,
    intent: settings.intent ?? null,
    onChange() {},
    openAudio: async (options) => {
      permissionCalls++
      input = options.onSpeech
      return settings.openAudio ? settings.openAudio(options) : audio
    },
    connectSocket(_url, next) {
      callbacks = next
      return {
        send(data) {
          sent.push(typeof data === "string" ? data : data.slice())
        },
        async close() {
          socketCloses++
          await settings.closeSocket?.()
          callbacks?.closed()
        },
      }
    },
    api: {
      start: async (id, request) => {
        starts.push(request)
        return settings.start ? settings.start(id, request) : { ...session }
      },
      status: async () => ({ ...session }),
      ticket: async () => ({
        ticket: "x".repeat(43),
        url: "ws://localhost/v1/voice/audio?ticket=" + "x".repeat(43),
        expiresAt: session.joinExpiresAt,
      }),
      end: async (id, sid) => {
        ends++
        const result = settings.end
          ? await settings.end(id, sid)
          : { ...session, status: "ended" as const }
        session.status = result.status
        return result
      },
    },
  })
  t.after(() => controller.close())
  function control(value: object) {
    callbacks!.message(JSON.stringify({ version: 1, ...value }))
  }
  function ready() {
    control({
      type: "session.ready",
      session: { ...session, status: "active" },
    })
  }
  function receipt(): VoiceActivity {
    const request = controls()
      .filter((x) => x.type === "activity.start")
      .at(-1)!.clientRequestId
    const result: VoiceActivity = {
      activityId: randomUUID(),
      clientRequestId: request,
      receiptId: randomUUID(),
      ordinal: controls().filter((x) => x.type === "activity.start").length,
      userMessageId: randomUUID(),
      assistantMessageId: randomUUID(),
      status: "receiving",
    }
    control({ type: "activity.registered", activity: result })
    return result
  }
  function controls(): Array<{
    type: string
    clientRequestId: string
    activityId: string
    lastFrame: number
  }> {
    return sent
      .filter((x): x is string => typeof x === "string")
      .map((x) => JSON.parse(x))
  }
  function output(a: VoiceActivity, seq = 1) {
    const bytes = encodeVoiceFrame(
      { activityId: a.activityId, sequence: seq, pcm: new Uint8Array(4800) },
      "output"
    )
    callbacks!.message(bytes.buffer)
  }
  return {
    controller,
    session,
    accountId,
    conversationId,
    starts,
    values,
    pending,
    audio,
    sent,
    played,
    input: (e: SpeechEvent) => input(e),
    control,
    ready,
    receipt,
    controls,
    output,
    raw: (value: unknown) => callbacks!.message(value),
    pagehide: () => target.dispatchEvent(new Event("pagehide")),
    lifecycleCount: () => lifecycleListeners.size,
    drain: () => drain?.(),
    counts: () => ({
      permissionCalls,
      closes,
      interrupts,
      socketCloses,
      ends,
      capture,
    }),
  }
}

test("permission is explicit; denial and late permission after Stop admit nothing", async (t) => {
  const denied = fixture(t, {
    openAudio: async () => {
      throw Error("PRIVATE_MIC_ERROR")
    },
  })
  assert.equal(denied.counts().permissionCalls, 0)
  await denied.controller.start()
  assert.equal(denied.starts.length, 0)
  assert.equal(voiceBusy(denied.controller.snapshot()), false)
  assert.ok(!JSON.stringify(denied.controller.snapshot()).includes("PRIVATE"))
  const permission = deferred<VoiceAudio>()
  const late = fixture(t, { openAudio: () => permission.promise })
  const starting = late.controller.start()
  await flush()
  late.controller.stop()
  await late.controller.start()
  assert.equal(late.counts().permissionCalls, 1)
  assert.equal(late.controller.snapshot().permissionPending, true)
  permission.resolve(late.audio)
  await starting
  assert.equal(late.counts().closes, 1)
  assert.equal(late.starts.length, 0)
  assert.equal(late.controller.snapshot().permissionPending, false)
})

test("registration gates immutable ordered PCM, and acknowledgement requires exact response boundary plus drain", async (t) => {
  const f = fixture(t)
  await f.controller.start()
  assert.equal(f.counts().capture, false)
  f.ready()
  assert.equal(f.counts().capture, true)
  f.input({ type: "start" })
  const pcm = new Uint8Array([1, 2, 3, 4])
  f.input({ type: "audio", pcm })
  pcm.fill(9)
  f.input({ type: "end" })
  assert.equal(f.sent.filter((x) => typeof x !== "string").length, 0)
  const a = f.receipt()
  const frame = f.sent.find((x): x is Uint8Array => typeof x !== "string")!
  assert.deepEqual(decodeVoiceFrame(frame, "input"), {
    activityId: a.activityId,
    sequence: 1,
    pcm: new Uint8Array([1, 2, 3, 4]),
  })
  assert.equal(f.controls().at(-1)!.type, "activity.end")
  f.output(a)
  f.control({
    type: "output.caption",
    activityId: a.activityId,
    content: "Provisional only",
  })
  assert.equal(f.controller.snapshot().caption, "Provisional only")
  assert.equal(
    f.controls().some((x) => x.type === "playback.finished"),
    false
  )
  f.control({ type: "response.end", activityId: a.activityId, lastFrame: 1 })
  assert.equal(
    f.controls().some((x) => x.type === "playback.finished"),
    false
  )
  f.drain()
  assert.deepEqual(f.controls().at(-1), {
    version: 1,
    type: "playback.finished",
    sessionId: f.session.sessionId,
    activityId: a.activityId,
    lastFrame: 1,
  })
  f.drain()
  assert.equal(
    f.controls().filter((x) => x.type === "playback.finished").length,
    1
  )
  assert.ok(![...f.values.values()].join("").includes("Provisional only"))
})

test("new speech clears playback synchronously and fences old registration, frames, captions and drain callbacks", async (t) => {
  const f = fixture(t)
  await f.controller.start()
  f.ready()
  f.input({ type: "start" })
  const first = f.receipt()
  f.input({ type: "audio", pcm: new Uint8Array(3200) })
  f.input({ type: "end" })
  f.output(first)
  f.control({
    type: "response.end",
    activityId: first.activityId,
    lastFrame: 1,
  })
  const previous = f.counts().interrupts
  f.input({ type: "start" })
  assert.equal(f.counts().interrupts, previous + 1)
  const secondRequest = f.controls().at(-1)!.clientRequestId
  assert.notEqual(secondRequest, first.clientRequestId)
  f.control({ type: "activity.registered", activity: first })
  f.output(first, 2)
  f.control({
    type: "output.caption",
    activityId: first.activityId,
    content: "Late private text",
  })
  f.drain()
  assert.deepEqual(f.played, [1])
  assert.equal(f.controller.snapshot().caption, "")
  assert.equal(
    f.controls().some((x) => x.type === "playback.finished"),
    false
  )
  const second = f.receipt()
  assert.notEqual(second.activityId, first.activityId)
})

test("wrong/future final frames, queue overflow and malformed output stop safely without acknowledgement", async (t) => {
  for (const mode of ["premature", "future", "input-limit", "caption"]) {
    const f = fixture(t)
    await f.controller.start()
    f.ready()
    f.input({ type: "start" })
    const a = f.receipt()
    if (mode === "input-limit")
      f.input({ type: "audio", pcm: new Uint8Array(3202) })
    else if (mode === "caption")
      f.control({
        type: "output.caption",
        activityId: a.activityId,
        content: "x".repeat(64001),
      })
    else {
      f.input({ type: "audio", pcm: new Uint8Array(3200) })
      f.input({ type: "end" })
      if (mode === "future") f.output(a)
      f.control({
        type: "response.end",
        activityId: a.activityId,
        lastFrame: mode === "future" ? 2 : 1,
      })
    }
    await flush()
    assert.equal(f.counts().capture, false)
    assert.equal(f.counts().ends, 1)
    assert.equal(
      f.controls().some((x) => x.type === "playback.finished"),
      false
    )
  }
})

test("lost admission keeps only the same UUID; reload Check never requests audio or reconnects", async (t) => {
  const f = fixture(t, {
    start: async () => {
      throw new WorkspaceError(0)
    },
  })
  await f.controller.start()
  const intent = f.controller.snapshot().intent!
  assert.equal(intent.kind, "voice")
  assert.deepEqual(f.pending.get(f.accountId, f.conversationId), intent)
  const raw = [...f.values.values()].join("")
  assert.ok(
    !raw.includes("ticket") &&
      !raw.includes("ws:") &&
      !raw.includes("transcript")
  )
  const r = fixture(t, { intent })
  await r.controller.check()
  assert.deepEqual(r.starts, [intent.clientRequestId])
  assert.equal(r.counts().permissionCalls, 0)
  assert.equal(r.controller.snapshot().intent, null)
  assert.equal(r.controller.snapshot().phase, "interrupted")
  r.controller.stop()
  await flush()
  assert.equal(voiceBusy(r.controller.snapshot()), false)
})

test("Stop and disposal settle late admission without opening a socket or changing another owner", async (t) => {
  const admission = deferred<VoiceSession>(),
    f = fixture(t, { start: () => admission.promise })
  const starting = f.controller.start()
  await flush()
  f.controller.close()
  admission.resolve(f.session)
  await starting
  await flush()
  assert.equal(f.counts().ends, 1)
  assert.equal(f.counts().socketCloses, 0)
  assert.equal(f.controller.snapshot().intent, null)
  assert.equal(f.counts().closes, 1)
})

test("pending local cleanup and rejected cleanup cannot silently permit another microphone", async (t) => {
  const cleanup = deferred<void>(),
    f = fixture(t, { closeAudio: () => cleanup.promise })
  await f.controller.start()
  f.ready()
  f.controller.stop()
  await flush()
  assert.equal(f.controller.snapshot().cleanupPending, true)
  await f.controller.start()
  assert.equal(f.counts().permissionCalls, 1)
  cleanup.reject(new Error("PRIVATE_CLOSE_FAILURE"))
  await flush()
  assert.equal(f.controller.snapshot().cleanupFailed, true)
  await f.controller.start()
  assert.equal(f.counts().permissionCalls, 1)
  assert.ok(!JSON.stringify(f.controller.snapshot()).includes("PRIVATE"))
})

test("storage failure and explicit quota failure expose safe feedback without caption/transcript persistence or retry", async (t) => {
  const denied = fixture(t, { storageFailure: true })
  await denied.controller.start()
  assert.equal(denied.starts.length, 0)
  const f = fixture(t)
  await f.controller.start()
  f.ready()
  f.control({ type: "session.failure", failureCode: "provider_unavailable" })
  await flush()
  assert.equal(f.starts.length, 1)
  assert.equal(f.counts().ends, 1)
  assert.equal(voiceBusy(f.controller.snapshot()), false)
})

test("an old admission after Check and a newer explicit Start cannot clear its UUID or close its media", async (t) => {
  const first = deferred<VoiceSession>(),
    next = deferred<VoiceSession>()
  let calls = 0
  const serverEnds: Array<{ conversationId: string; sessionId: string }> = []
  const f = fixture(t, {
    start: async () => {
      calls++
      if (calls === 1) return first.promise
      if (calls === 2) return { ...f.session, status: "ended" }
      return next.promise
    },
    end: async (id, sid) => {
      serverEnds.push({ conversationId: id, sessionId: sid })
      return { ...f.session, sessionId: sid, operationId: sid, status: "ended" }
    },
  })
  const oldStart = f.controller.start()
  await flush()
  const oldIntent = f.controller.snapshot().intent!
  await f.controller.check()
  await flush()
  const newStart = f.controller.start()
  await flush()
  const newIntent = f.controller.snapshot().intent!
  assert.notEqual(newIntent.clientRequestId, oldIntent.clientRequestId)
  first.resolve({ ...f.session })
  await oldStart
  assert.ok(serverEnds.some((end) => end.sessionId === f.session.sessionId))
  assert.ok(serverEnds.every((end) => end.conversationId === f.conversationId))
  assert.equal(
    f.controller.snapshot().intent?.clientRequestId,
    newIntent.clientRequestId
  )
  assert.equal(
    f.pending.get(f.accountId, f.conversationId)?.clientRequestId,
    newIntent.clientRequestId
  )
  assert.equal(f.counts().closes, 1)
  assert.equal(f.controller.snapshot().phase, "starting")
  const sid = randomUUID()
  next.resolve({
    ...f.session,
    sessionId: sid,
    operationId: sid,
    status: "starting",
  })
  await newStart
  assert.equal(f.controller.snapshot().sessionId, sid)
  assert.ok(serverEnds.every((end) => end.sessionId !== sid))
})

test("binary output before session.ready is rejected rather than treated as stale activity output", async (t) => {
  const f = fixture(t)
  await f.controller.start()
  const frame = encodeVoiceFrame(
    { activityId: randomUUID(), sequence: 1, pcm: new Uint8Array(4800) },
    "output"
  )
  f.raw(frame.buffer)
  await flush()
  assert.equal(f.played.length, 0)
  assert.equal(f.counts().ends, 1)
  assert.equal(
    f.controls().some((message) => message.type === "playback.finished"),
    false
  )
})

test("pagehide during permission fences late media without admission and removes its lifecycle listener", async (t) => {
  const permission = deferred<VoiceAudio>(),
    f = fixture(t, { openAudio: () => permission.promise })
  const starting = f.controller.start()
  assert.equal(f.lifecycleCount(), 1)
  f.pagehide()
  assert.equal(f.lifecycleCount(), 0)
  assert.equal(f.controller.snapshot().cleanupPending, true)
  permission.resolve(f.audio)
  await starting
  await flush()
  assert.equal(f.counts().closes, 1)
  assert.equal(f.starts.length, 0)
  assert.equal(f.controller.snapshot().cleanupPending, false)
})

test("definitive rejected Check clears only its unresolved UUID without requesting a microphone", async (t) => {
  const intent = { kind: "voice" as const, clientRequestId: randomUUID() }
  const f = fixture(t, {
    intent,
    start: async () => {
      throw new WorkspaceError(409)
    },
  })
  await f.controller.check()
  assert.equal(f.controller.snapshot().intent, null)
  assert.equal(f.pending.get(f.accountId, f.conversationId), null)
  assert.equal(f.counts().permissionCalls, 0)
  assert.equal(voiceBusy(f.controller.snapshot()), false)
})

test("the fixed session deadline stops capture and settles admission without renewing or reconnecting", async (t) => {
  const f = fixture(t)
  f.session.joinExpiresAt = new Date(Date.now() + 20).toISOString()
  f.session.expiresAt = new Date(Date.now() + 30).toISOString()
  await f.controller.start()
  f.ready()
  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.equal(f.counts().capture, false)
  assert.equal(f.counts().ends, 1)
  assert.equal(f.counts().permissionCalls, 1)
  assert.equal(f.starts.length, 1)
  assert.equal(voiceBusy(f.controller.snapshot()), false)
})

test("replacement controllers wait for old audio and socket joins instead of resetting cleanup flags", async (t) => {
  for (const resource of ["audio", "socket"]) {
    const mediaOwner = createVoiceMediaOwner(),
      cleanup = deferred<void>()
    const old = fixture(t, {
      mediaOwner,
      ...(resource === "audio"
        ? { closeAudio: () => cleanup.promise }
        : { closeSocket: () => cleanup.promise }),
    })
    await old.controller.start()
    old.ready()
    old.controller.close()
    const replacement = fixture(t, { mediaOwner })
    await replacement.controller.start()
    assert.equal(replacement.counts().permissionCalls, 0)
    assert.equal(replacement.controller.snapshot().cleanupPending, true)
    cleanup.resolve()
    await flush()
    await replacement.controller.start()
    assert.equal(replacement.counts().permissionCalls, 1)
    replacement.controller.close()
    await flush()
    assert.equal(mediaOwner.snapshot(), "free")
  }
})

test("failed cleanup stays owned across multiple controller/account replacements", async (t) => {
  for (const resource of ["audio", "socket"]) {
    const mediaOwner = createVoiceMediaOwner()
    const close = async () => {
      throw new Error("PRIVATE_UNJOINED_RESOURCE")
    }
    const old = fixture(t, {
      mediaOwner,
      ...(resource === "audio"
        ? { closeAudio: close }
        : { closeSocket: close }),
    })
    await old.controller.start()
    old.ready()
    old.controller.close()
    await flush()
    for (let i = 0; i < 2; i++) {
      const replacement = fixture(t, { mediaOwner })
      await replacement.controller.start()
      assert.equal(replacement.counts().permissionCalls, 0)
      assert.equal(replacement.starts.length, 0)
      assert.equal(replacement.controller.snapshot().cleanupFailed, true)
      assert.ok(
        !JSON.stringify(replacement.controller.snapshot()).includes("PRIVATE")
      )
      replacement.controller.close()
    }
    assert.equal(mediaOwner.snapshot(), "failed")
  }
})

test("late permission remains owned across replacement until its actual resource closes", async (t) => {
  const mediaOwner = createVoiceMediaOwner(),
    permission = deferred<VoiceAudio>(),
    cleanup = deferred<void>()
  const old = fixture(t, {
    mediaOwner,
    openAudio: () => permission.promise,
    closeAudio: () => cleanup.promise,
  })
  const starting = old.controller.start()
  old.controller.close()
  const replacement = fixture(t, { mediaOwner })
  await replacement.controller.start()
  assert.equal(replacement.counts().permissionCalls, 0)
  permission.resolve(old.audio)
  await flush()
  assert.equal(old.counts().closes, 1)
  assert.equal(replacement.controller.snapshot().cleanupPending, true)
  cleanup.resolve()
  await starting
  await flush()
  await replacement.controller.start()
  assert.equal(replacement.counts().permissionCalls, 1)
  assert.equal(old.starts.length, 0)
})

test("failed setup cleanup is retained before any VoiceAudio handoff", async (t) => {
  const mediaOwner = createVoiceMediaOwner()
  let closeCalls = 0
  const old = fixture(t, {
    mediaOwner,
    openAudio: async ({ ownership }) => {
      ownership.own(async () => {
        closeCalls++
        throw Error("PRIVATE_CONTEXT_CLOSE")
      })
      throw Error("PRIVATE_SETUP_ERROR")
    },
  })
  await old.controller.start()
  old.controller.close()
  await flush()
  const replacement = fixture(t, { mediaOwner })
  await replacement.controller.start()
  assert.equal(closeCalls, 1)
  assert.equal(old.starts.length, 0)
  assert.equal(replacement.counts().permissionCalls, 0)
  assert.equal(replacement.controller.snapshot().cleanupFailed, true)
})
