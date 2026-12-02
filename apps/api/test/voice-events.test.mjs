import assert from "node:assert/strict"
import { test } from "node:test"
import { Diagnostics, loadConfig } from "@conversations/service-runtime"
import { domainEventSchema, durableChannel } from "@conversations/shared"
import { createEventRelay } from "../dist/realtime.js"
import { fixture, until } from "./fixtures/voice-fixture.mjs"

test("voice history and session events publish in durable order while diagnostics exclude all content/capabilities", async (t) => {
  const logs = []
  const diagnostics = new Diagnostics(
    loadConfig("api", {
      DATABASE_URL: "postgresql://fixture:fixture@localhost/fixture",
      REDIS_URL: "redis://localhost",
      LOG_LEVEL: "info",
      TRACE_SAMPLE_RATIO: "1",
    }),
    { stream: { write: (value) => logs.push(value) } }
  )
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
    }
  } finally {
    relay.stop()
    await relay.close()
    receiver.disconnect()
  }
})
