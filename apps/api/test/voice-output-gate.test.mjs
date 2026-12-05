import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { Buffer } from "node:buffer"
import { VoiceProviderError } from "@conversations/voice-provider"
import { fixture, until } from "./fixtures/voice-fixture.mjs"

async function history(f, c) {
  return (await f.request("GET", `/v1/conversations/${c}/messages`)).json()
    .items
}
async function begin(t, fake = {}) {
  const f = await fixture(t, { fake: { holdAsr: true, ...fake } }),
    c = (await f.create()).id,
    s = (await f.start(c)).json().sessionId,
    x = await f.open(c, s),
    a = await x.activity()
  x.pcm(a)
  x.send({ type: "activity.end", activityId: a.activityId })
  await until(() => f.provider.transcriptions.length === 1)
  return { f, c, s, x, a }
}
async function sealed(f, a) {
  await until(
    async () =>
      (
        await f.pool.query(
          "SELECT final_frame FROM voice_activities WHERE id=$1",
          [a.activityId]
        )
      ).rows[0]?.final_frame
  )
}
function held(x, a) {
  assert.ok(x.audio.every((frame) => frame.activityId !== a.activityId))
  assert.ok(
    !x.frames.some(
      (frame) =>
        frame.activityId === a.activityId &&
        ["output.caption", "response.end"].includes(frame.type)
    )
  )
}
async function stop(f, c, s, x) {
  x.send({ type: "session.stop" })
  await until(async () =>
    ["ended", "interrupted", "failed"].includes(
      (await f.request("GET", f.path(c, s))).json().status
    )
  )
}

test("a drained reply after delayed ASR survives immediate Stop or next speech and seeds a new session", async (t) => {
  for (const action of ["stop", "next-speech"])
    await t.test(action, async (t) => {
      const { f, c, s, x, a } = await begin(t)
      f.provider.finish(0, "Ready.")
      await sealed(f, a)
      held(x, a)
      f.provider.transcriptions[0].job.resolve(
        "Remember the synthetic blue pine code."
      )
      await until(() => x.frames.some((frame) => frame.type === "response.end"))
      assert.equal((await history(f, c))[0].state, "completed")
      x.send({
        type: "playback.finished",
        sessionId: s,
        activityId: a.activityId,
        lastFrame: 1,
      })
      await until(async () => (await history(f, c))[1]?.state === "completed")
      // Stop or speak again as soon as exact drain is confirmed; there is no
      // additional ASR grace period after the audible response.
      if (action === "next-speech") {
        const b = await x.activity()
        assert.notEqual(b.activityId, a.activityId)
        assert.deepEqual(
          f.provider.responses[1].opts.context.map((m) => [m.role, m.content]),
          [
            ["user", "Remember the synthetic blue pine code."],
            ["assistant", "Ready."],
          ]
        )
      }
      await stop(f, c, s, x)
      const next = (await f.start(c)).json().sessionId,
        reopened = await f.open(c, next)
      await reopened.activity()
      assert.deepEqual(
        f.provider.responses
          .at(-1)
          .opts.context.map((m) => [m.role, m.content]),
        [
          ["user", "Remember the synthetic blue pine code."],
          ["assistant", "Ready."],
        ]
      )
      const rows = await history(f, c)
      assert.deepEqual(
        rows.slice(0, 2).map((m) => m.state),
        ["completed", "completed"]
      )
      if (action === "next-speech")
        assert.ok(rows.slice(2, 4).every((m) => m.state === "interrupted"))
    })
})

test("back-to-back playback acknowledgement and Stop or next speech cannot erase the saved user", async (t) => {
  for (const action of ["stop", "next-speech"])
    await t.test(action, async (t) => {
      const { f, c, s, x, a } = await begin(t)
      f.provider.finish(0, "Ready.")
      await sealed(f, a)
      f.provider.transcriptions[0].job.resolve(
        "Remember the synthetic blue pine code."
      )
      await until(() => x.frames.some((m) => m.type === "response.end"))
      x.send({
        type: "playback.finished",
        sessionId: s,
        activityId: a.activityId,
        lastFrame: 1,
      })
      if (action === "next-speech") await x.activity()
      await stop(f, c, s, x)
      assert.equal((await history(f, c))[0].state, "completed")
      const next = (await f.start(c)).json().sessionId,
        reopened = await f.open(c, next)
      await reopened.activity()
      const context = f.provider.responses.at(-1).opts.context
      assert.deepEqual(
        [context[0].role, context[0].content],
        ["user", "Remember the synthetic blue pine code."]
      )
      // Stop may win before the acknowledgement transaction. That does not
      // authorize completing the assistant, but the input was already saved.
      const firstAssistant = (await history(f, c))[1]
      assert.ok(["completed", "interrupted"].includes(firstAssistant.state))
      assert.equal(
        context.some((m) => m.role === "assistant"),
        firstAssistant.state === "completed"
      )
    })
})

test("ASR-first output streams before provider finality and still requires an exact final drain", async (t) => {
  const { f, c, s, x, a } = await begin(t)
  f.provider.transcriptions[0].job.resolve("Saved before the response.")
  await until(async () => (await history(f, c))[0]?.state === "completed")
  const response = f.provider.responses[0]
  response.opts.onOutput({
    type: "audio",
    frame: 1,
    pcm: Buffer.alloc(4800, 3),
  })
  response.opts.onOutput({ type: "transcript", content: "Streaming caption" })
  await until(
    () =>
      x.audio.length === 1 && x.frames.some((m) => m.type === "output.caption")
  )
  assert.ok(!x.frames.some((m) => m.type === "response.end"))
  assert.equal((await history(f, c))[1].state, "pending")
  response.opts.onOutput({
    type: "audio",
    frame: 2,
    pcm: Buffer.alloc(4800, 4),
  })
  response.result.resolve({ transcript: "Complete answer.", finalFrame: 2 })
  await until(() =>
    x.frames.some((m) => m.type === "response.end" && m.lastFrame === 2)
  )
  x.send({
    type: "playback.finished",
    sessionId: s,
    activityId: a.activityId,
    lastFrame: 2,
  })
  await until(async () =>
    (await history(f, c)).every((m) => m.state === "completed")
  )
  assert.deepEqual(
    x.audio.map((frame) => frame.sequence),
    [1, 2]
  )
})

test("new speech still interrupts released unfinished playback while preserving its saved user", async (t) => {
  const { f, c, x } = await begin(t)
  f.provider.transcriptions[0].job.resolve("Saved user before barge-in.")
  await until(async () => (await history(f, c))[0]?.state === "completed")
  const old = f.provider.responses[0]
  old.opts.onOutput({ type: "audio", frame: 1, pcm: Buffer.alloc(4800) })
  await until(() => x.audio.length === 1)
  await x.activity()
  const rows = await history(f, c)
  assert.deepEqual(
    rows.slice(0, 2).map((m) => m.state),
    ["completed", "interrupted"]
  )
  assert.ok(old.closeCalls > 0)
  assert.deepEqual(
    f.provider.responses[1].opts.context.map((m) => [m.role, m.content]),
    [["user", "Saved user before barge-in."]]
  )
  old.opts.onOutput({ type: "audio", frame: 2, pcm: Buffer.alloc(4800) })
  assert.equal(x.audio.length, 1)
  assert.ok(!x.frames.some((m) => m.type === "response.end"))
})

test("held output is discarded on Stop, new activity or ASR failure and late callbacks cannot leak it", async (t) => {
  for (const mode of ["stop", "new-activity", "asr-failure"])
    await t.test(mode, async (t) => {
      const { f, c, s, x, a } = await begin(t, { ignoreAbort: true })
      f.provider.finish(0, "Unreleased old answer.")
      await sealed(f, a)
      held(x, a)
      if (mode === "asr-failure") {
        f.provider.transcriptions[0].job.reject(
          new VoiceProviderError("provider_error")
        )
      } else {
        x.send(
          mode === "stop"
            ? { type: "session.stop" }
            : { type: "activity.start", clientRequestId: randomUUID() }
        )
        await until(() => f.provider.transcriptions[0].signal.aborted)
        f.provider.transcriptions[0].job.resolve(
          "Late old user must not commit."
        )
      }
      if (mode === "new-activity") {
        await until(() => f.provider.responses.length === 2)
        f.provider.finish(0, "Late old output must not play.")
        const b = x.frames.findLast(
          (m) => m.type === "activity.registered"
        ).activity
        x.pcm(b)
        x.send({ type: "activity.end", activityId: b.activityId })
        await until(() => f.provider.transcriptions.length === 2)
        f.provider.transcriptions[1].job.resolve("New user.")
        f.provider.finish(1, "New answer.")
        await until(() =>
          x.frames.some(
            (m) => m.type === "response.end" && m.activityId === b.activityId
          )
        )
        assert.ok(x.audio.every((frame) => frame.activityId === b.activityId))
      } else {
        await until(async () =>
          ["ended", "interrupted", "failed"].includes(
            (await f.request("GET", f.path(c, s))).json().status
          )
        )
      }
      held(x, a)
      const rows = await history(f, c)
      assert.equal(rows[0].content, "")
      assert.ok(
        rows
          .slice(0, 2)
          .every((m) => ["interrupted", "failed"].includes(m.state))
      )
    })
})

test("a sealed but withheld response cannot accept a premature playback acknowledgement", async (t) => {
  const { f, c, s, x, a } = await begin(t)
  f.provider.finish()
  await sealed(f, a)
  held(x, a)
  x.send({
    type: "playback.finished",
    sessionId: s,
    activityId: a.activityId,
    lastFrame: 1,
  })
  await until(
    async () =>
      (await f.request("GET", f.path(c, s))).json().status === "failed"
  )
  held(x, a)
  assert.ok((await history(f, c)).every((m) => m.state !== "completed"))
})

test("held output bounds frame overhead, item count and the latest caption without releasing partial output", async (t) => {
  for (const mode of ["frame-bytes", "frame-items", "caption-bytes"])
    await t.test(mode, async (t) => {
      const { f, c, s, x, a } = await begin(t),
        response = f.provider.responses[0]
      let rejected
      try {
        // 424 full chunks contain less than 2MiB PCM, but framed owned backlog
        // exceeds that budget. Tiny chunks independently exercise the item cap.
        const count =
            mode === "frame-items" ? 4097 : mode === "frame-bytes" ? 424 : 423,
          bytes = mode === "frame-items" ? 2 : 4800
        for (let frame = 1; frame <= count; frame++)
          response.opts.onOutput({
            type: "audio",
            frame,
            pcm: Buffer.alloc(bytes),
          })
        response.opts.onOutput({
          type: "transcript",
          content: "x".repeat(4096),
        })
      } catch (error) {
        rejected = error
        response.result.reject(error) // Real adapters settle callback failures.
      }
      assert.ok(rejected instanceof VoiceProviderError)
      assert.equal(rejected.code, "output_limit")
      await until(
        async () =>
          (await f.request("GET", f.path(c, s))).json().status === "failed"
      )
      held(x, a)
    })
})

test("only the latest held caption is retained across cumulative replacements", async (t) => {
  const { f, x, a } = await begin(t),
    response = f.provider.responses[0]
  response.opts.onOutput({ type: "audio", frame: 1, pcm: Buffer.alloc(4800) })
  for (let i = 0; i < 40; i++)
    response.opts.onOutput({ type: "transcript", content: "x".repeat(64000) })
  response.opts.onOutput({ type: "transcript", content: "Latest caption." })
  response.result.resolve({ transcript: "Latest caption.", finalFrame: 1 })
  await sealed(f, a)
  held(x, a)
  f.provider.transcriptions[0].job.resolve("Saved user.")
  await until(() => x.frames.some((m) => m.type === "response.end"))
  assert.deepEqual(
    x.frames.filter((m) => m.type === "output.caption").map((m) => m.content),
    ["Latest caption."]
  )
})
