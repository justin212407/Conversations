import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { VoiceProviderError } from "@conversations/voice-provider"
import { Diagnostics, loadConfig } from "@conversations/service-runtime"
import { domainEventSchema, durableChannel } from "@conversations/shared"
import { createEventRelay } from "../dist/realtime.js"
import { deferred, fixture, until } from "./fixtures/voice-fixture.mjs"

function recordedDiagnostics() {
  const logs = [],
    spans = []
  const diagnostics = new Diagnostics(
    loadConfig("api", {
      DATABASE_URL: "postgresql://fixture:fixture@localhost/fixture",
      REDIS_URL: "redis://localhost",
      LOG_LEVEL: "info",
      TRACE_SAMPLE_RATIO: "1",
    }),
    {
      stream: { write: (value) => logs.push(value) },
      exporter: {
        export(batch, callback) {
          spans.push(...batch)
          callback({ code: 0 })
        },
        async shutdown() {},
      },
    }
  )
  return { logs, spans, diagnostics }
}
const liveLogs = (logs) =>
  logs
    .map((line) => JSON.parse(line))
    .filter((line) => line.stage === "provider.generate")

test("voice history and session events publish in durable order while diagnostics exclude all content/capabilities", async (t) => {
  const { logs, spans, diagnostics } = recordedDiagnostics()
  const f = await fixture(t, {
    diagnostics,
    fake: { userText: "PRIVATE_USER_AUDIO_CANARY" },
  })
  const c = (await f.create()).id,
    admitted = await f.start(c),
    s = admitted.json().sessionId
  const receiver = f.redis.duplicate({ lazyConnect: true }),
    events = []
  receiver.on("error", () => {})
  await receiver.connect()
  receiver.on("message", (_channel, encoded) =>
    events.push(domainEventSchema.parse(JSON.parse(encoded)))
  )
  await receiver.subscribe(durableChannel(c))
  const relay = createEventRelay(f.store, f.redis, diagnostics)
  relay.start()
  try {
    const x = await f.open(c, s),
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
    const metrics = await diagnostics.registry.metrics(),
      encoded = logs.join("")
    assert.match(metrics, /stage="voice.admit"/)
    assert.match(metrics, /stage="voice.transcribe"/)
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
    const liveSpans = spans.filter((span) => span.name === "provider.generate")
    assert.equal(liveSpans.length, 1)
    assert.equal(liveSpans[0].attributes.outcome, "success")
    assert.equal(liveSpans[0].attributes.conversationId, c)
    assert.match(metrics, /conversations_active_connections\{service="api"\} 0/)
    for (const value of [
      "PRIVATE_USER_AUDIO_CANARY",
      "PRIVATE_ASSISTANT_AUDIO_CANARY",
      f.tokens.alice,
      x.issued.ticket,
      x.issued.url,
    ]) {
      assert.ok(!encoded.includes(value))
      assert.ok(!metrics.includes(value))
      assert.ok(
        !JSON.stringify(spans.map((span) => span.attributes)).includes(value)
      )
    }
  } finally {
    relay.stop()
    await relay.close()
    receiver.disconnect()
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
