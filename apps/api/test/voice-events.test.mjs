import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID, randomBytes, createHash } from "node:crypto"
import { createServer } from "node:http"
import process from "node:process"
import { setTimeout as delay } from "node:timers/promises"
import { WebSocket } from "ws"
import { VoiceProviderError } from "@conversations/voice-provider"
import {
  ConversationConflict,
  InputLimitExceeded,
} from "@conversations/database"
import { voiceDiagnosticFailure } from "../dist/voice-connection.js"
import {
  Diagnostics,
  loadConfig,
  loadRealtimeConfig,
} from "@conversations/service-runtime"
import { domainEventSchema, durableChannel } from "@conversations/shared"
import { createEventRelay, createRealtimeApi } from "../dist/realtime.js"
import { createGateway } from "../../realtime/dist/gateway.js"
import { deferred, fixture, until, origin } from "./fixtures/voice-fixture.mjs"
const { fetch } = globalThis

function recordedDiagnostics(service = "api", options = {}) {
  const logs = [],
    spans = []
  const diagnostics = new Diagnostics(
    loadConfig(service, {
      DATABASE_URL: "postgresql://fixture:fixture@localhost/fixture",
      REDIS_URL: "redis://localhost",
      LOG_LEVEL: "info",
      TRACE_SAMPLE_RATIO: options.disabled ? "0" : "1",
    }),
    {
      stream: {
        write: (value) => {
          if (options.throwing)
            throw new Error("PRIVATE_DIAGNOSTIC_SINK_CANARY")
          logs.push(value)
        },
      },
      exporter: {
        export(batch, callback) {
          spans.push(...batch)
          if (options.throwing) throw new Error("PRIVATE_EXPORTER_CANARY")
          callback({ code: 0 })
        },
        async shutdown() {},
      },
    }
  )
  return { logs, spans, diagnostics }
}
async function realtimeReceiver(t, f, config, diagnostics, conversationId) {
  config.REALTIME_API_URL = `http://127.0.0.1:${f.app.server.address().port}`
  const server = createServer()
  const gateway = createGateway({
    server,
    config,
    diagnostics,
    redisUrl: process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56379",
  })
  let ws, closing
  const frames = []
  const close = () =>
    (closing ??= (async () => {
      ws?.terminate()
      gateway.stop()
      try {
        await gateway.close()
      } finally {
        await new Promise((resolve) => server.close(resolve))
      }
    })())
  t.after(close)
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject)
      server.listen(0, "127.0.0.1", resolve)
    })
    config.REALTIME_PUBLIC_URL = `ws://127.0.0.1:${server.address().port}/v1/connect`
    await until(async () => {
      try {
        await gateway.check()
        return true
      } catch {
        return false
      }
    })
    const response = await f.request(
      "POST",
      "/v1/realtime-tickets",
      { conversationId },
      "alice",
      { origin }
    )
    assert.equal(response.statusCode, 201)
    ws = new WebSocket(response.json().url, { origin })
    ws.on("error", () => {})
    ws.on("message", (encoded) => frames.push(JSON.parse(encoded.toString())))
    await until(() => frames.some((frame) => frame.type === "connection.ready"))
    return { frames, close }
  } catch (error) {
    await close()
    throw error
  }
}

async function correlatedTicket(f, c, s, traceId) {
  const response = await fetch(
    `http://127.0.0.1:${f.app.server.address().port}${f.path(c, s)}/audio-ticket`,
    {
      method: "POST",
      headers: {
        authorization: "Bearer " + f.tokens.alice,
        origin,
        "content-type": "application/json",
        traceparent: `00-${traceId}-1234567890abcdef-01`,
        baggage: "private=PRIVATE_BAGGAGE_CANARY",
      },
      body: "{}",
    }
  )
  assert.equal(response.status, 201)
  return response.json()
}

const liveLogs = (logs) =>
  logs
    .map((line) => JSON.parse(line))
    .filter((line) => line.stage === "provider.generate")

test("voice history and session events publish in durable order while diagnostics exclude all content/capabilities", async (t) => {
  const { logs, spans, diagnostics } = recordedDiagnostics()
  const realtime = recordedDiagnostics("realtime")
  const config = loadRealtimeConfig({
    NODE_ENV: "test",
    REALTIME_INTERNAL_SECRET: randomBytes(32).toString("base64url"),
    REALTIME_REDIS_PREFIX: "voice_events_" + randomUUID().replaceAll("-", ""),
    CLERK_AUTHORIZED_PARTIES: origin,
  })
  const f = await fixture(t, {
    diagnostics,
    fake: { userText: "PRIVATE_USER_AUDIO_CANARY" },
    realtime: (store, auth, redis) =>
      createRealtimeApi({ store, auth, redis, config }),
  })
  const c = (await f.create()).id,
    admitted = await f.start(c),
    s = admitted.json().sessionId
  const receiver = f.redis.duplicate({ lazyConnect: true }),
    events = []
  t.after(() => receiver.disconnect())
  receiver.on("error", () => {})
  await receiver.connect()
  receiver.on("message", (_channel, encoded) =>
    events.push(domainEventSchema.parse(JSON.parse(encoded)))
  )
  await receiver.subscribe(durableChannel(c))
  const relay = createEventRelay(f.store, f.redis, diagnostics)
  const delivered = await realtimeReceiver(
    t,
    f,
    config,
    realtime.diagnostics,
    c
  )
  relay.start()
  try {
    const traceId = randomUUID().replaceAll("-", "")
    const x = await f.open(c, s, {
        issued: await correlatedTicket(f, c, s, traceId),
      }),
      a = await x.activity()
    x.pcm(a)
    x.send({ type: "activity.end", activityId: a.activityId })
    await until(() => f.provider.transcriptions.length === 1)
    f.provider.finish(0, "PRIVATE_ASSISTANT_AUDIO_CANARY")
    await until(() => x.frames.some((m) => m.type === "response.end"))
    x.send({
      type: "playback.finished",
      sessionId: s,
      activityId: a.activityId,
      lastFrame: 1,
    })
    await until(
      () => events.filter((e) => e.type === "message.completed").length === 2
    )
    x.send({ type: "session.stop" })
    await until(() =>
      events.some(
        (e) =>
          e.type === "voice.session.updated" &&
          e.payload.session.status === "ended"
      )
    )
    assert.equal(new Set(events.map((e) => e.eventId)).size, events.length)
    assert.ok(
      events.every((e, i) => !i || e.sequence === events[i - 1].sequence + 1)
    )
    const completed = events.filter((e) => e.type === "message.completed")
    assert.deepEqual(
      completed.map((e) => [e.payload.message.id, e.payload.message.role]),
      [
        [a.userMessageId, "user"],
        [a.assistantMessageId, "assistant"],
      ]
    )
    await until(
      () =>
        delivered.frames.filter((event) => event.type === "message.completed")
          .length === 2
    )
    await until(
      async () =>
        (
          await f.pool.query(
            "SELECT count(*)::int AS n FROM handoffs WHERE delivered_at IS NULL"
          )
        ).rows[0].n === 0
    )
    relay.stop()
    await relay.close()
    await delivered.close()
    const metrics =
        (await diagnostics.registry.metrics()) +
        (await realtime.diagnostics.registry.metrics()),
      encoded = logs.concat(realtime.logs).join("")
    assert.match(metrics, /stage="voice.admit"/)
    assert.match(metrics, /stage="voice.transcribe"/)
    for (const stage of ["provider.transcribe", "voice.commit_user"]) {
      assert.match(
        metrics,
        new RegExp(
          `stage="${stage}",outcome="success",failure_code="none"[^}]*} 1`
        )
      )
    }
    assert.match(metrics, /stage="voice.finalize"/)
    assert.match(
      metrics,
      /stage="provider.generate",outcome="success",failure_code="none"[^}]*} 1/
    )
    assert.match(
      metrics,
      /conversations_operation_duration_seconds_count\{[^}]*stage="provider.generate",outcome="success"[^}]*} 1/
    )
    assert.equal(liveLogs(logs).length, 1)
    assert.equal(liveLogs(logs)[0].messageId, a.assistantMessageId)
    await diagnostics.shutdown()
    await realtime.diagnostics.shutdown()
    const liveSpans = spans.filter((span) => span.name === "provider.generate")
    assert.equal(liveSpans.length, 1)
    assert.equal(liveSpans[0].attributes.outcome, "success")
    assert.equal(liveSpans[0].attributes.conversationId, c)
    const ticketSpan = spans.find((span) =>
      span.attributes["http.route"]?.endsWith("/audio-ticket")
    )
    assert.equal(ticketSpan.spanContext().traceId, traceId)
    assert.equal(liveSpans[0].spanContext().traceId, traceId)
    const stored = (
      await f.pool.query(
        "SELECT payload FROM handoffs WHERE type='message.completed' ORDER BY sequence"
      )
    ).rows.map((row) => row.payload)
    for (const event of stored) {
      assert.equal(event.correlation?.traceparent?.split("-")[1], traceId)
      const finalizer = spans.find(
        (span) =>
          span.name ===
            (event.payload.message.role === "user"
              ? "voice.commit_user"
              : "voice.playback") &&
          span.attributes.messageId === event.payload.message.id &&
          span.spanContext().spanId ===
            event.correlation?.traceparent?.split("-")[2]
      )
      assert.ok(
        finalizer,
        "The durable event must carry its real mutation span"
      )
      const published = spans.find(
        (span) =>
          span.name === "event.publish" &&
          span.attributes.eventId === event.eventId
      )
      assert.equal(
        published.parentSpanContext.spanId,
        finalizer.spanContext().spanId
      )
      assert.equal(published.attributes.messageId, event.payload.message.id)
      const received = realtime.spans.find(
        (span) =>
          span.name === "event.deliver" &&
          span.attributes.eventId === event.eventId
      )
      assert.equal(
        received.parentSpanContext.spanId,
        published.spanContext().spanId
      )
      assert.equal(received.spanContext().traceId, traceId)
      assert.equal(received.attributes.messageId, event.payload.message.id)
      const frame = delivered.frames.find(
        (frame) => frame.eventId === event.eventId
      )
      assert.equal(frame.payload.message.id, event.payload.message.id)
      assert.deepEqual(Object.keys(frame.correlation), ["requestId"])
    }
    assert.match(metrics, /conversations_active_connections\{service="api"\} 0/)
    assert.match(
      metrics,
      /conversations_active_connections\{service="realtime"\} 0/
    )
    for (const value of [
      "PRIVATE_USER_AUDIO_CANARY",
      "PRIVATE_ASSISTANT_AUDIO_CANARY",
      "PRIVATE_BAGGAGE_CANARY",
      f.tokens.alice,
      x.issued.ticket,
      x.issued.url,
    ]) {
      assert.ok(!encoded.includes(value))
      assert.ok(!metrics.includes(value))
      assert.ok(
        !JSON.stringify(
          spans.concat(realtime.spans).map((span) => span.attributes)
        ).includes(value)
      )
    }
  } finally {
    relay.stop()
    await relay.close()
    receiver.disconnect()
    await delivered.close()
    const keys = await f.redis.keys(config.REALTIME_REDIS_PREFIX + ":*")
    if (keys.length) await f.redis.del(...keys)
  }
})

test("one bounded Live diagnostic joins cancellation and classifies setup, response and cleanup failures", async (t) => {
  for (const mode of ["cancel", "setup", "result", "cleanup"])
    await t.test(mode, async (t) => {
      const { logs, spans, diagnostics } = recordedDiagnostics()
      const barrier = deferred()
      const f = await fixture(t, {
        diagnostics,
        allowCloseFailure: mode === "cleanup",
        fake: {
          closeBarrier: mode === "cancel" ? barrier : undefined,
          closeFailure: mode === "cleanup",
        },
        providerFactory:
          mode === "setup"
            ? () => ({
                async transcribe() {
                  throw new Error("PRIVATE_PROVIDER_FAILURE_CANARY")
                },
                openResponse() {
                  throw new VoiceProviderError("provider_unavailable")
                },
                async close() {},
              })
            : undefined,
      })
      const c = (await f.create()).id,
        s = (await f.start(c)).json().sessionId,
        x = await f.open(c, s)
      if (mode === "setup") {
        x.send({ type: "activity.start", clientRequestId: randomUUID() })
      } else {
        const a = await x.activity()
        assert.equal(liveLogs(logs).length, 0)
        if (mode === "result") {
          x.pcm(a)
          x.send({ type: "activity.end", activityId: a.activityId })
          await until(() => f.provider.transcriptions.length === 1)
          f.provider.responses[0].result.reject(
            new VoiceProviderError("output_limit")
          )
        } else {
          x.send({ type: "session.stop" })
          if (mode === "cancel") {
            await until(
              async () =>
                (await f.request("GET", f.path(c, s))).json().status ===
                "ending"
            )
            assert.equal(liveLogs(logs).length, 0)
            barrier.resolve()
          }
        }
      }
      await until(() => liveLogs(logs).length === 1)
      const expected = {
        cancel: "interrupted",
        setup: "provider_unavailable",
        result: "output_limit",
        cleanup: "provider_error",
      }[mode]
      assert.equal(liveLogs(logs)[0].outcome, "failed")
      assert.equal(liveLogs(logs)[0].failureCode, expected)
      assert.ok(Number.isFinite(liveLogs(logs)[0].durationMs))
      const metrics = await diagnostics.registry.metrics()
      assert.match(
        metrics,
        new RegExp(
          'stage="provider.generate",outcome="failed",failure_code="' +
            expected +
            '"[^}]*} 1'
        )
      )
      assert.ok(!logs.join("").includes("PRIVATE_PROVIDER_FAILURE_CANARY"))
      await diagnostics.shutdown()
      const liveSpans = spans.filter(
        (span) => span.name === "provider.generate"
      )
      assert.equal(liveSpans.length, 1)
      assert.equal(liveSpans[0].attributes.failureCode, expected)
      assert.equal(liveSpans[0].status.code, 2)
      assert.ok(
        !JSON.stringify(liveSpans.map((span) => span.attributes)).includes(
          "PRIVATE_PROVIDER_FAILURE_CANARY"
        )
      )
    })
})

test("voice classification preserves generic dependency/domain failures, primary identity and one work execution", async () => {
  const { diagnostics, logs } = recordedDiagnostics()
  const cases = [
    [new Error("PRIVATE_DATABASE_ERROR_CANARY"), "dependency_unavailable"],
    [new ConversationConflict(), "conflict"],
    [new InputLimitExceeded(), "context_limit"],
    [new VoiceProviderError("provider_unavailable"), "provider_unavailable"],
  ]
  for (const [failure] of cases) {
    let calls = 0
    await assert.rejects(
      diagnostics.run(
        "voice.transcribe",
        {},
        async () => {
          calls++
          throw failure
        },
        undefined,
        voiceDiagnosticFailure
      ),
      (error) => error === failure
    )
    assert.equal(calls, 1)
  }
  await diagnostics.shutdown()
  assert.deepEqual(
    logs.map((line) => JSON.parse(line).failureCode),
    cases.map(([, code]) => code)
  )
  assert.ok(!logs.join("").includes("PRIVATE_DATABASE_ERROR_CANARY"))
})

test("voice Stop reuses its durable ending and terminal results", async (t) => {
  const f = await fixture(t)
  const c = (await f.create()).id,
    s = (await f.start(c)).json().sessionId
  const x = await f.open(c, s)
  const activity = await x.activity()
  x.pcm(activity)
  x.send({ type: "activity.end", activityId: activity.activityId })
  await until(() => f.provider.transcriptions.length === 1)
  f.provider.finish()
  await until(() => x.frames.some((frame) => frame.type === "response.end"))
  x.send({
    type: "playback.finished",
    sessionId: s,
    activityId: activity.activityId,
    lastFrame: 1,
  })
  const owner = await f.store.provisionAccount("user_api_alice")
  const messages = () => f.store.listMessages(owner.id, c)
  await until(async () =>
    (await messages()).every((m) => m.state === "completed")
  )
  const before = await messages()
  assert.equal(before.length, 2)

  const requestEnd = f.store.voice.requestEnd.bind(f.store.voice)
  let endingTransactions = 0
  f.store.voice.requestEnd = async (...args) => {
    endingTransactions++
    return requestEnd(...args)
  }
  x.send({ type: "session.stop" })
  await until(
    async () => (await f.store.voice.get(owner.id, c, s)).status === "ended"
  )
  const firstStopTransactions = endingTransactions

  const get = f.store.voice.get.bind(f.store.voice)
  let terminalRetryReads = 0
  f.store.voice.get = async (...args) => {
    terminalRetryReads++
    return get(...args)
  }
  const repeated = await f.request("POST", f.path(c, s) + "/end", {})
  assert.equal(repeated.statusCode, 200)
  assert.equal(repeated.json().status, "ended")
  assert.deepEqual(await messages(), before)
  assert.equal(await f.store.commands.activeOperation(owner.id, c), null)
  assert.equal(f.provider.transcriptions.length, 1)
  assert.deepEqual(
    {
      firstStopTransactions,
      terminalRetryTransactions: endingTransactions - firstStopTransactions,
      terminalRetryReads,
    },
    {
      firstStopTransactions: 1,
      terminalRetryTransactions: 1,
      terminalRetryReads: 0,
    }
  )
})

test("voice Stop recovery confirms ending after the original transaction fails", async (t) => {
  for (const expiry of ["before expiry", "after expiry"])
    await t.test(expiry, async (t) => {
      const expired = expiry === "after expiry"
      const f = await fixture(t)
      const c = (await f.create()).id,
        s = (await f.start(c)).json().sessionId
      const x = await f.open(c, s)
      const owner = await f.store.provisionAccount("user_api_alice")
      const get = () => f.store.voice.get(owner.id, c, s)
      const requestEnd = f.store.voice.requestEnd.bind(f.store.voice)
      const settle = f.store.voice.settle.bind(f.store.voice)
      let endingAvailable = false,
        failures = 0,
        settlements = 0
      t.after(() => {
        endingAvailable = true
      })
      f.store.voice.requestEnd = async (...args) => {
        if (!endingAvailable) {
          failures++
          throw new Error("Synthetic unavailable ending transaction")
        }
        return requestEnd(...args)
      }
      f.store.voice.settle = async (...args) => {
        assert.equal((await get()).status, expired ? "interrupted" : "ending")
        const session = await settle(...args)
        settlements++
        return session
      }

      x.send({ type: "session.stop" })
      try {
        await until(() => failures > 0)
        const active = await f.store.commands.activeOperation(owner.id, c)
        assert.equal(active?.operationId, s)
        assert.equal(settlements, 0)
        if (expired)
          await f.pool.query(
            "UPDATE voice_sessions SET created_at=clock_timestamp()-interval '10 minutes', join_expires_at=clock_timestamp()-interval '9 minutes', expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
            [s]
          )
      } finally {
        endingAvailable = true
      }
      await until(() => settlements === 1)
      const session = await get()
      assert.equal(session.status, expired ? "interrupted" : "ended")
      assert.equal(session.failureCode, expired ? "expired" : null)
      assert.equal(await f.store.commands.activeOperation(owner.id, c), null)
      assert.equal(f.provider.responses.length, 0)
    })
})

test("one failed provider join records one cleanup outcome without a fallback dependency counter", async (t) => {
  const capture = recordedDiagnostics()
  const f = await fixture(t, {
    diagnostics: capture.diagnostics,
    fake: { closeFailure: true },
    allowCloseFailure: true,
  })
  const c = (await f.create()).id,
    s = (await f.start(c)).json().sessionId
  const x = await f.open(c, s, {
    issued: await correlatedTicket(f, c, s, randomUUID().replaceAll("-", "")),
  })
  const activity = await x.activity()
  let settlements = 0
  const settle = f.store.voice.settle.bind(f.store.voice)
  f.store.voice.settle = async (...args) => {
    settlements++
    return settle(...args)
  }
  x.send({ type: "session.stop" })
  await until(() => x.ws.readyState === WebSocket.CLOSED)
  await until(() =>
    capture.logs.some((line) => JSON.parse(line).stage === "voice.end")
  )
  const closes = f.provider.responses[0].closeCalls
  // A failed resource join remains visible; shutdown cannot turn it into a
  // database-only recovery attempt or repeat provider cleanup.
  await assert.rejects(f.app.close())
  assert.equal(settlements, 0)
  assert.equal(f.provider.responses.length, 1)
  assert.equal(f.provider.transcriptions.length, 0)
  assert.equal(f.provider.responses[0].closeCalls, closes)
  const owner = await f.store.provisionAccount("user_api_alice")
  assert.equal((await f.store.voice.get(owner.id, c, s)).status, "ending")
  assert.equal(
    (await f.store.commands.activeOperation(owner.id, c)).operationId,
    s
  )
  assert.deepEqual(
    (await f.pool.query("SELECT id,state FROM messages ORDER BY sequence"))
      .rows,
    [
      { id: activity.userMessageId, state: "pending" },
      { id: activity.assistantMessageId, state: "pending" },
    ]
  )
  const events = (
    await f.pool.query(
      "SELECT payload FROM handoffs WHERE type LIKE 'message.%' ORDER BY sequence"
    )
  ).rows.map((row) => row.payload)
  assert.deepEqual(
    events.map((event) => event.type),
    ["message.created", "message.created"]
  )
  const metrics = await capture.diagnostics.registry.metrics()
  assert.match(metrics, /conversations_active_connections\{service="api"\} 0/)
  const spans = capture.spans.filter((span) => span.name === "voice.end")
  const logs = capture.logs
    .map((line) => JSON.parse(line))
    .filter((line) => line.stage === "voice.end")
  assert.equal(spans.length, 1)
  assert.equal(logs.length, 1)
  assert.equal(spans[0].attributes.outcome, "failed")
  assert.equal(spans[0].attributes.failureCode, "provider_error")
  assert.equal(logs[0].outcome, "failed")
  assert.equal(logs[0].failureCode, "provider_error")
  const failedOutcomes = metrics
    .split("\n")
    .filter(
      (line) =>
        line.startsWith("conversations_operations_total{") &&
        line.includes('stage="voice.end"') &&
        line.includes('outcome="failed"')
    )
    .map((line) => ({
      failureCode: line.match(/failure_code="([^"]+)"/)[1],
      count: Number(line.split(" ").at(-1)),
    }))
  assert.deepEqual(failedOutcomes, [
    { failureCode: "provider_error", count: 1 },
  ])
})

test("durable-only settlement recovery counts each recorded cleanup attempt once", async (t) => {
  const capture = recordedDiagnostics()
  const f = await fixture(t, { diagnostics: capture.diagnostics })
  const c = (await f.create()).id,
    s = (await f.start(c)).json().sessionId
  const x = await f.open(c, s, {
      issued: await correlatedTicket(f, c, s, randomUUID().replaceAll("-", "")),
    }),
    activity = await x.activity()
  x.pcm(activity)
  x.send({ type: "activity.end", activityId: activity.activityId })
  await until(
    async () =>
      (
        await f.pool.query("SELECT state FROM messages WHERE id=$1", [
          activity.userMessageId,
        ])
      ).rows[0].state === "completed"
  )
  let available = false,
    attempts = 0
  const settle = f.store.voice.settle.bind(f.store.voice)
  f.store.voice.settle = async (...args) => {
    attempts++
    if (!available) throw new Error("PRIVATE_RECOVERY_OUTCOME_CANARY")
    return settle(...args)
  }
  x.send({ type: "session.stop" })
  await until(
    () =>
      capture.logs
        .map((line) => JSON.parse(line))
        .filter(
          (line) => line.stage === "voice.end" && line.outcome === "failed"
        ).length >= 2
  )
  assert.ok(
    attempts >= 2,
    "The initial settlement and a background recovery must both fail"
  )
  const owner = await f.store.provisionAccount("user_api_alice")
  assert.equal((await f.store.voice.get(owner.id, c, s)).status, "ending")
  assert.equal(
    (await f.store.commands.activeOperation(owner.id, c)).operationId,
    s
  )
  assert.deepEqual(
    (await f.pool.query("SELECT state FROM messages ORDER BY sequence")).rows,
    [{ state: "completed" }, { state: "pending" }]
  )
  const closes = f.provider.responses[0].closeCalls
  available = true
  await until(
    async () => (await f.store.voice.get(owner.id, c, s)).status === "ended"
  )
  assert.equal(await f.store.commands.activeOperation(owner.id, c), null)
  await f.app.close()
  assert.equal(f.provider.responses.length, 1)
  assert.equal(f.provider.transcriptions.length, 1)
  assert.equal(f.provider.responses[0].closeCalls, closes)
  assert.deepEqual(
    (await f.pool.query("SELECT id,state FROM messages ORDER BY sequence"))
      .rows,
    [
      { id: activity.userMessageId, state: "completed" },
      { id: activity.assistantMessageId, state: "interrupted" },
    ]
  )
  const events = (
    await f.pool.query(
      "SELECT payload FROM handoffs WHERE type LIKE 'message.%' ORDER BY sequence"
    )
  ).rows.map((row) => row.payload)
  assert.equal(events.length, 4)
  assert.deepEqual(
    events
      .filter((event) => event.type !== "message.created")
      .map((event) => [event.type, event.payload.message.id]),
    [
      ["message.completed", activity.userMessageId],
      ["message.interrupted", activity.assistantMessageId],
    ]
  )
  const spans = capture.spans.filter((span) => span.name === "voice.end")
  const logs = capture.logs
    .map((line) => JSON.parse(line))
    .filter((line) => line.stage === "voice.end")
  assert.equal(spans.length, attempts)
  assert.equal(logs.length, attempts)
  assert.ok(
    spans.filter((span) => span.attributes.outcome === "failed").length >= 2
  )
  assert.equal(
    spans.filter((span) => span.attributes.outcome === "success").length,
    1
  )
  const recorded = new Map()
  for (const span of spans) {
    const matches = logs.filter(
      (line) =>
        line.spanId === span.spanContext().spanId &&
        line.traceId === span.spanContext().traceId
    )
    assert.equal(matches.length, 1)
    assert.equal(matches[0].failureCode, span.attributes.failureCode)
    assert.equal(matches[0].outcome, span.attributes.outcome)
    const key = span.attributes.outcome + "/" + span.attributes.failureCode
    recorded.set(key, (recorded.get(key) ?? 0) + 1)
  }
  const metrics = await capture.diagnostics.registry.metrics()
  assert.match(metrics, /conversations_active_connections\{service="api"\} 0/)
  const serialized =
    capture.logs.join("") +
    JSON.stringify(capture.spans.map((span) => span.attributes)) +
    metrics
  for (const canary of [
    "PRIVATE_RECOVERY_OUTCOME_CANARY",
    f.tokens.alice,
    x.issued.ticket,
    x.issued.url,
  ])
    assert.ok(!serialized.includes(canary))
  const counted = metrics
    .split("\n")
    .filter(
      (line) =>
        line.startsWith("conversations_operations_total{") &&
        line.includes('stage="voice.end"')
    )
    .map((line) => [
      line.match(/outcome="([^"]+)"/)[1] +
        "/" +
        line.match(/failure_code="([^"]+)"/)[1],
      Number(line.split(" ").at(-1)),
    ])
  assert.deepEqual(counted.sort(), [...recorded].sort())
})

test("Stop preserves a finished playback acknowledgement already being processed", async (t) => {
  const f = await fixture(t)
  const c = (await f.create()).id
  const s = (await f.start(c)).json().sessionId
  const x = await f.open(c, s)
  const a = await x.activity()
  x.pcm(a)
  x.send({ type: "activity.end", activityId: a.activityId })
  await until(() => f.provider.responses[0]?.ended)
  f.provider.finish()
  await until(() => x.frames.some((frame) => frame.type === "response.end"))

  const entered = deferred()
  const release = deferred()
  const endPersisted = deferred()
  const acknowledge = f.store.voice.acknowledgePlayback.bind(f.store.voice)
  const requestEnd = f.store.voice.requestEnd.bind(f.store.voice)
  f.store.voice.acknowledgePlayback = async (...args) => {
    entered.resolve()
    await release.promise
    await assert.rejects(
      acknowledge(...args.slice(0, -1), Date.now() - 1000),
      ConversationConflict
    )
    return acknowledge(...args)
  }
  f.store.voice.requestEnd = async (...args) => {
    const result = await requestEnd(...args)
    endPersisted.resolve()
    return result
  }
  x.send({
    type: "playback.finished",
    sessionId: s,
    activityId: a.activityId,
    lastFrame: 1,
  })
  await entered.promise
  x.ws.close()
  const stop = f.request("POST", f.path(c, s) + "/end", {})
  try {
    await Promise.race([endPersisted.promise, delay(250)])
  } finally {
    release.resolve()
  }
  assert.equal((await stop).statusCode, 200)
  const { rows } = await f.pool.query(
    "SELECT status, acknowledged_frame FROM voice_activities WHERE id = $1",
    [a.activityId]
  )
  assert.deepEqual(rows, [{ status: "completed", acknowledged_frame: 1 }])
  const owner = await f.store.provisionAccount("user_api_alice")
  const messages = await f.store.listMessages(owner.id, c)
  assert.deepEqual(
    messages.map(({ role, state }) => ({ role, state })),
    [
      { role: "user", state: "completed" },
      { role: "assistant", state: "completed" },
    ]
  )
})

test("Stop recovers after the original access check joins beyond the bounded wait", async (t) => {
  const f = await fixture(t, { allowCloseFailure: true })
  const c = (await f.create()).id
  const s = (await f.start(c)).json().sessionId
  const x = await f.open(c, s)
  const a = await x.activity()
  x.pcm(a)
  x.send({ type: "activity.end", activityId: a.activityId })
  await until(() => f.provider.transcriptions.length === 1)
  f.provider.finish()
  await until(() => x.frames.some((frame) => frame.type === "response.end"))
  x.send({
    type: "playback.finished",
    sessionId: s,
    activityId: a.activityId,
    lastFrame: 1,
  })
  const owner = await f.store.provisionAccount("user_api_alice")
  const readMessages = () => f.store.listMessages(owner.id, c)
  await until(async () =>
    (await readMessages()).every((m) => m.state === "completed")
  )
  const before = (await readMessages()).map(({ id, state, content }) => ({
    id,
    state,
    content,
  }))

  const entered = deferred(),
    release = deferred()
  t.after(() => release.resolve())
  const checkOwner = f.store.voice.checkOwner.bind(f.store.voice)
  let held = false
  let checked = false
  f.store.voice.checkOwner = async (...args) => {
    if (!held) {
      held = true
      const verified = await checkOwner(...args)
      entered.resolve()
      await release.promise
      checked = true
      return verified
    }
    return checkOwner(...args)
  }
  try {
    await until(() => held)
    await entered.promise
    const stop = await f.request("POST", f.path(c, s) + "/end", {})
    assert.equal(stop.statusCode, 503)
    assert.equal(checked, false)
    assert.equal((await f.store.voice.get(owner.id, c, s)).status, "ending")
    assert.equal(
      (await f.store.commands.activeOperation(owner.id, c)).operationId,
      s
    )
  } finally {
    release.resolve()
  }

  await until(
    async () => (await f.store.voice.get(owner.id, c, s)).status === "ended"
  )
  assert.equal(checked, true)
  assert.equal(await f.store.commands.activeOperation(owner.id, c), null)
  const repeat = await f.request("POST", f.path(c, s) + "/end", {})
  assert.equal(repeat.statusCode, 200)
  assert.equal(repeat.json().status, "ended")
  assert.deepEqual(
    (await readMessages()).map(({ id, state, content }) => ({
      id,
      state,
      content,
    })),
    before
  )
  await f.app.close()
  assert.equal(f.provider.responses.length, 1)
  assert.equal(f.provider.transcriptions.length, 1)
})

test("playback control failures retain diagnostic dependency/conflict categories without changing product settlement", async (t) => {
  for (const mode of ["storage", "conflict"])
    await t.test(mode, async (t) => {
      const capture = recordedDiagnostics()
      const f = await fixture(t, { diagnostics: capture.diagnostics })
      const c = (await f.create()).id,
        s = (await f.start(c)).json().sessionId,
        traceId = randomUUID().replaceAll("-", "")
      const x = await f.open(c, s, {
          issued: await correlatedTicket(f, c, s, traceId),
        }),
        a = await x.activity()
      x.pcm(a)
      x.send({ type: "activity.end", activityId: a.activityId })
      await until(() => f.provider.transcriptions.length === 1)
      f.provider.finish()
      await until(() => x.frames.some((frame) => frame.type === "response.end"))

      const failure =
        mode === "storage"
          ? new Error("PRIVATE_ACK_STORAGE_ERROR_CANARY")
          : Object.assign(new ConversationConflict(), {
              message: "PRIVATE_ACK_CONFLICT_ERROR_CANARY",
            })
      const acknowledge = f.store.voice.acknowledgePlayback.bind(f.store.voice)
      let calls = 0
      f.store.voice.acknowledgePlayback = async (...args) => {
        calls++
        if (calls === 1) throw failure
        return acknowledge(...args)
      }
      x.send({
        type: "playback.finished",
        sessionId: s,
        activityId: a.activityId,
        lastFrame: 1,
      })
      const terminal = await until(async () => {
        const session = (await f.request("GET", f.path(c, s))).json()
        return session.status === "failed" && session
      })
      await f.voice.close()
      const metrics = await capture.diagnostics.registry.metrics()
      await capture.diagnostics.shutdown()

      // Preserve the existing product mapping and completed authoritative user.
      assert.equal(terminal.failureCode, "provider_error")
      assert.equal(
        x.frames.find((frame) => frame.type === "session.failure").failureCode,
        "provider_error"
      )
      assert.deepEqual(
        (await f.pool.query("SELECT id,state FROM messages ORDER BY sequence"))
          .rows,
        [
          { id: a.userMessageId, state: "completed" },
          { id: a.assistantMessageId, state: "failed" },
        ]
      )
      assert.deepEqual(
        (
          await f.pool.query(
            "SELECT id,status,failure_code FROM operations WHERE id=$1",
            [s]
          )
        ).rows,
        [{ id: s, status: "failed", failure_code: "provider_error" }]
      )
      const events = (
        await f.pool.query(
          "SELECT payload FROM handoffs WHERE type LIKE 'message.%' ORDER BY sequence"
        )
      ).rows.map((row) => row.payload)
      assert.equal(events.length, 4)
      assert.deepEqual(
        events
          .filter((event) => event.type !== "message.created")
          .map((event) => [event.type, event.payload.message.id]),
        [
          ["message.completed", a.userMessageId],
          ["message.failed", a.assistantMessageId],
        ]
      )
      assert.equal(calls, 1)
      assert.equal(f.provider.responses.length, 1)
      assert.equal(f.provider.transcriptions.length, 1)
      assert.match(
        metrics,
        /conversations_active_connections\{service="api"\} 0/
      )
      const serialized =
        capture.logs.join("") +
        JSON.stringify(capture.spans.map((span) => span.attributes)) +
        metrics
      for (const canary of [
        "PRIVATE_ACK_STORAGE_ERROR_CANARY",
        "PRIVATE_ACK_CONFLICT_ERROR_CANARY",
        f.tokens.alice,
        x.issued.ticket,
        x.issued.url,
      ])
        assert.ok(!serialized.includes(canary))

      const expected =
        mode === "storage" ? "dependency_unavailable" : "conflict"
      const playback = capture.spans.find(
        (span) => span.name === "voice.playback"
      )
      const lifecycle = capture.spans.find(
        (span) => span.name === "voice.activity"
      )
      assert.equal(playback.spanContext().traceId, traceId)
      assert.equal(lifecycle.spanContext().traceId, traceId)
      assert.equal(playback.attributes.messageId, a.assistantMessageId)
      assert.equal(lifecycle.attributes.operationId, s)
      assert.deepEqual(
        {
          playback: playback.attributes.failureCode,
          activity: lifecycle.attributes.failureCode,
        },
        { playback: expected, activity: expected }
      )
      for (const stage of ["voice.playback", "voice.activity"]) {
        const records = capture.logs
          .map((line) => JSON.parse(line))
          .filter((record) => record.stage === stage)
        assert.equal(records.length, 1)
        assert.equal(records[0].failureCode, expected)
        assert.match(
          metrics,
          new RegExp(
            'stage="' +
              stage +
              '",outcome="failed",failure_code="' +
              expected +
              '"[^}]*} 1'
          )
        )
      }
    })
})

test("transcription failure and pending cancellation retain ticket-to-cleanup-to-real-delivery causality", async (t) => {
  for (const scenario of ["quota", "interruption"])
    await t.test(scenario, async (t) => {
      const api = recordedDiagnostics(),
        realtime = recordedDiagnostics("realtime")
      const config = loadRealtimeConfig({
        NODE_ENV: "test",
        REALTIME_INTERNAL_SECRET: randomBytes(32).toString("base64url"),
        REALTIME_REDIS_PREFIX:
          "voice_failure_" + randomUUID().replaceAll("-", ""),
        CLERK_AUTHORIZED_PARTIES: origin,
      })
      const f = await fixture(t, {
        diagnostics: api.diagnostics,
        fake: {
          asrFailure: scenario === "quota" ? "provider_unavailable" : undefined,
          holdAsr: scenario === "interruption",
          abortError: true,
        },
        realtime: (store, auth, redis) =>
          createRealtimeApi({ store, auth, redis, config }),
      })
      const c = (await f.create()).id,
        s = (await f.start(c)).json().sessionId
      const delivered = await realtimeReceiver(
        t,
        f,
        config,
        realtime.diagnostics,
        c
      )
      const relay = createEventRelay(f.store, f.redis, api.diagnostics)
      relay.start()
      try {
        const traceId = randomUUID().replaceAll("-", "")
        const x = await f.open(c, s, {
            issued: await correlatedTicket(f, c, s, traceId),
          }),
          a = await x.activity()
        x.pcm(a)
        x.send({ type: "activity.end", activityId: a.activityId })
        await until(() => f.provider.transcriptions.length === 1)
        if (scenario === "interruption") x.send({ type: "session.stop" })
        const state = scenario === "quota" ? "failed" : "interrupted"
        await until(
          () =>
            delivered.frames.filter(
              (event) => event.type === "message." + state
            ).length === 2
        )
        await until(
          async () =>
            (
              await f.pool.query(
                "SELECT count(*)::int AS n FROM handoffs WHERE delivered_at IS NULL"
              )
            ).rows[0].n === 0
        )
        relay.stop()
        await relay.close()
        await delivered.close()
        await api.diagnostics.shutdown()
        await realtime.diagnostics.shutdown()
        const cleanup = api.spans.find((span) => span.name === "voice.end")
        const lifecycle = api.spans.find(
          (span) => span.name === "voice.activity"
        )
        const ticket = api.spans.find((span) =>
          span.attributes["http.route"]?.endsWith("/audio-ticket")
        )
        assert.equal(
          lifecycle.parentSpanContext.spanId,
          ticket.spanContext().spanId
        )
        assert.equal(cleanup.spanContext().traceId, traceId)
        assert.equal(lifecycle.attributes.operationId, s)
        assert.equal(
          lifecycle.attributes.failureCode,
          scenario === "quota" ? "provider_unavailable" : "interrupted"
        )
        const messages = (
          await f.pool.query("SELECT id,state FROM messages ORDER BY sequence")
        ).rows
        assert.deepEqual(messages, [
          { id: a.userMessageId, state },
          { id: a.assistantMessageId, state },
        ])
        const stored = (
          await f.pool.query(
            "SELECT payload FROM handoffs WHERE type=$1 ORDER BY sequence",
            ["message." + state]
          )
        ).rows.map((row) => row.payload)
        assert.equal(stored.length, 2)
        for (const event of stored) {
          assert.equal(
            event.correlation.traceparent.split("-")[2],
            cleanup.spanContext().spanId
          )
          const publication = api.spans.find(
            (span) =>
              span.name === "event.publish" &&
              span.attributes.eventId === event.eventId
          )
          const delivery = realtime.spans.find(
            (span) =>
              span.name === "event.deliver" &&
              span.attributes.eventId === event.eventId
          )
          assert.equal(
            publication.parentSpanContext.spanId,
            cleanup.spanContext().spanId
          )
          assert.equal(
            delivery.parentSpanContext.spanId,
            publication.spanContext().spanId
          )
          assert.equal(delivery.spanContext().traceId, traceId)
          assert.equal(delivery.attributes.messageId, event.payload.message.id)
          assert.equal(
            delivered.frames.filter((frame) => frame.eventId === event.eventId)
              .length,
            1
          )
        }
        assert.equal(f.provider.responses.length, 1)
        assert.equal(f.provider.transcriptions.length, 1)
        const metrics =
          (await api.diagnostics.registry.metrics()) +
          (await realtime.diagnostics.registry.metrics())
        assert.match(
          metrics,
          /conversations_active_connections\{service="api"\} 0/
        )
        assert.match(
          metrics,
          /conversations_active_connections\{service="realtime"\} 0/
        )
        const encoded =
          api.logs.concat(realtime.logs).join("") +
          JSON.stringify(
            api.spans.concat(realtime.spans).map((span) => span.attributes)
          ) +
          metrics
        for (const canary of [
          "PRIVATE_ASR_FAILURE_CANARY",
          "PRIVATE_ABORT_ERROR_CANARY",
          "PRIVATE_BAGGAGE_CANARY",
          f.tokens.alice,
          x.issued.ticket,
          x.issued.url,
        ])
          assert.ok(!encoded.includes(canary))
      } finally {
        relay.stop()
        await relay.close()
        await delivered.close()
        const keys = await f.redis.keys(config.REALTIME_REDIS_PREFIX + ":*")
        if (keys.length) await f.redis.del(...keys)
      }
    })
})

test("old grants and malformed optional diagnostic context retain the original ticket capability checks", async (t) => {
  const { diagnostics, logs, spans } = recordedDiagnostics()
  const f = await fixture(t, { diagnostics })
  for (const context of [
    undefined,
    { requestId: "PRIVATE_GRANT_CANARY", traceparent: "invalid" },
    {
      requestId: "PRIVATE_GRANT_CANARY",
      traceparent: `00-${randomUUID().replaceAll("-", "")}-1234567890abcdef-01`,
    },
    {
      requestId: randomUUID(),
      traceparent: `00-${randomUUID().replaceAll("-", "")}-1234567890abcdef-01`,
      tracestate: "PRIVATE_TRACESTATE_CANARY",
    },
  ]) {
    const c = (await f.create()).id,
      s = (await f.start(c)).json().sessionId
    const issued = (await f.ticket(c, s)).json()
    assert.deepEqual(Object.keys(issued).sort(), ["expiresAt", "ticket", "url"])
    const key =
      f.config.redisPrefix +
      ":audio-ticket:" +
      createHash("sha256").update(issued.ticket).digest("hex")
    const grant = JSON.parse(await f.redis.get(key))
    if (context) grant.correlation = context
    else delete grant.correlation
    await f.redis.set(key, JSON.stringify(grant), "PXAT", grant.ticketExpiresAt)
    const x = await f.open(c, s, { issued })
    await x.activity()
    x.send({ type: "session.stop" })
    await until(
      async () =>
        (await f.request("GET", f.path(c, s))).json().status === "ended"
    )
  }
  assert.equal(f.provider.responses.length, 4)
  await diagnostics.shutdown()
  const serialized =
    logs.join("") +
    JSON.stringify(spans.map((span) => span.attributes)) +
    (await diagnostics.registry.metrics()) +
    JSON.stringify((await f.pool.query("SELECT payload FROM handoffs")).rows)
  for (const canary of ["PRIVATE_GRANT_CANARY", "PRIVATE_TRACESTATE_CANARY"])
    assert.ok(!serialized.includes(canary))
})

test("voice outcomes and execution counts survive disabled tracing and throwing diagnostic sinks", async (t) => {
  for (const mode of ["enabled", "disabled", "throwing"])
    for (const scenario of [
      "success",
      "quota",
      "provider-timeout",
      "storage-failure",
      "pending-abort",
      "completed-user-interruption",
    ])
      await t.test(`${mode}/${scenario}`, async (t) => {
        const capture = recordedDiagnostics("api", {
          disabled: mode === "disabled",
          throwing: mode === "throwing",
        })
        const providerFailure = {
          quota: "provider_unavailable",
          "provider-timeout": "timeout",
        }[scenario]
        const storageFailure = scenario === "storage-failure"
        const automaticFailure = !!providerFailure || storageFailure
        const f = await fixture(t, {
          diagnostics: capture.diagnostics,
          fake: {
            userText: "PRIVATE_USER_MATRIX_CANARY",
            asrFailure:
              scenario === "quota" ? "provider_unavailable" : undefined,
            holdAsr:
              scenario === "pending-abort" ||
              scenario === "provider-timeout" ||
              storageFailure,
            abortError: scenario === "pending-abort",
          },
        })
        let commitAttempts = 0
        const commit = f.store.voice.commitUser.bind(f.store.voice)
        f.store.voice.commitUser = async (...args) => {
          commitAttempts++
          if (storageFailure) throw new Error("PRIVATE_COMMIT_ERROR_CANARY")
          return commit(...args)
        }
        const c = (await f.create()).id
        const s = (await f.start(c)).json().sessionId
        const x = await f.open(c, s),
          a = await x.activity()
        x.pcm(a)
        x.send({ type: "activity.end", activityId: a.activityId })
        await until(() => f.provider.transcriptions.length === 1)
        if (scenario === "provider-timeout" || storageFailure) {
          f.provider.finish(0, "PRIVATE_ASSISTANT_MATRIX_CANARY")
          const pending = f.provider.transcriptions[0].job
          if (storageFailure) pending.resolve("PRIVATE_USER_MATRIX_CANARY")
          else pending.reject(new VoiceProviderError("timeout"))
        } else if (scenario === "success") {
          f.provider.finish(0, "PRIVATE_ASSISTANT_MATRIX_CANARY")
          await until(() =>
            x.frames.some((frame) => frame.type === "response.end")
          )
          x.send({
            type: "playback.finished",
            sessionId: s,
            activityId: a.activityId,
            lastFrame: 1,
          })
          await until(
            async () =>
              (
                await f.pool.query(
                  "SELECT count(*)::int AS n FROM messages WHERE state='completed'"
                )
              ).rows[0].n === 2
          )
        } else if (scenario === "completed-user-interruption") {
          await until(
            async () =>
              (
                await f.pool.query("SELECT state FROM messages WHERE id=$1", [
                  a.userMessageId,
                ])
              ).rows[0].state === "completed"
          )
        }
        if (!automaticFailure) x.send({ type: "session.stop" })
        await until(async () =>
          ["ended", "failed", "interrupted"].includes(
            (await f.request("GET", f.path(c, s))).json().status
          )
        )
        await until(async () =>
          /conversations_active_connections\{service="api"\} 0/.test(
            await capture.diagnostics.registry.metrics()
          )
        )
        const rows = (
          await f.pool.query("SELECT id, state FROM messages ORDER BY sequence")
        ).rows
        assert.deepEqual(
          rows.map((row) => row.id),
          [a.userMessageId, a.assistantMessageId]
        )
        const states = {
          success: ["completed", "completed"],
          quota: ["failed", "failed"],
          "provider-timeout": ["failed", "failed"],
          "storage-failure": ["failed", "failed"],
          "pending-abort": ["interrupted", "interrupted"],
          "completed-user-interruption": ["completed", "interrupted"],
        }[scenario]
        assert.deepEqual(
          rows.map((row) => row.state),
          states
        )
        const events = (
          await f.pool.query(
            "SELECT payload FROM handoffs WHERE type LIKE 'message.%' ORDER BY sequence"
          )
        ).rows.map((row) => row.payload)
        assert.equal(events.length, 4)
        for (let i = 0; i < rows.length; i++) {
          const terminal = events.filter(
            (event) =>
              event.payload.message.id === rows[i].id &&
              event.type !== "message.created"
          )
          assert.equal(terminal.length, 1)
          assert.equal(terminal[0].type, "message." + states[i])
        }
        assert.equal(f.provider.responses.length, 1)
        assert.equal(f.provider.transcriptions.length, 1)
        const commitReached = !providerFailure && scenario !== "pending-abort"
        assert.equal(commitAttempts, Number(commitReached))
        if (automaticFailure) {
          assert.equal(x.audio.length, 0)
          assert.ok(!x.frames.some((frame) => frame.type === "response.end"))
        }
        await capture.diagnostics.shutdown()
        if (mode === "disabled") assert.equal(capture.spans.length, 0)
        else {
          const aggregate = capture.spans.find(
            (span) => span.name === "voice.transcribe"
          )
          const asr = capture.spans.filter(
            (span) => span.name === "provider.transcribe"
          )
          const commits = capture.spans.filter(
            (span) => span.name === "voice.commit_user"
          )
          const providerCode =
            providerFailure ??
            (scenario === "pending-abort" ? "interrupted" : "none")
          const commitCode = storageFailure ? "dependency_unavailable" : "none"
          assert.equal(
            aggregate.attributes.failureCode,
            storageFailure ? commitCode : providerCode
          )
          assert.equal(asr.length, 1)
          assert.equal(asr[0].attributes.failureCode, providerCode)
          assert.equal(commits.length, Number(commitReached))
          if (commitReached)
            assert.equal(commits[0].attributes.failureCode, commitCode)
          for (const stage of [...asr, ...commits]) {
            assert.equal(
              stage.parentSpanContext.spanId,
              aggregate.spanContext().spanId
            )
            assert.equal(
              stage.spanContext().traceId,
              aggregate.spanContext().traceId
            )
            assert.equal(stage.attributes.messageId, a.userMessageId)
          }
          const lifecycle = capture.spans.find(
            (span) => span.name === "voice.activity"
          )
          assert.equal(
            lifecycle.attributes.failureCode,
            automaticFailure
              ? (providerFailure ?? "dependency_unavailable")
              : scenario === "success"
                ? "none"
                : "interrupted"
          )
        }
        const metrics = await capture.diagnostics.registry.metrics()
        for (const value of [
          c,
          s,
          a.userMessageId,
          a.assistantMessageId,
          x.issued.ticket,
        ])
          assert.ok(!metrics.includes(value))
        const serialized =
          capture.logs.join("") +
          JSON.stringify(capture.spans.map((span) => span.attributes)) +
          metrics
        for (const canary of [
          "PRIVATE_USER_MATRIX_CANARY",
          "PRIVATE_ASSISTANT_MATRIX_CANARY",
          "PRIVATE_ABORT_ERROR_CANARY",
          "PRIVATE_COMMIT_ERROR_CANARY",
          "PRIVATE_DIAGNOSTIC_SINK_CANARY",
          "PRIVATE_EXPORTER_CANARY",
          f.tokens.alice,
          x.issued.url,
        ])
          assert.ok(!serialized.includes(canary))
      })
})
