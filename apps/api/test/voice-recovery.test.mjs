import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { WebSocket } from "ws"
import { deferred, fixture, until } from "./fixtures/voice-fixture.mjs"

async function admitted(f) {
  const c = (await f.create()).id
  const s = (await f.start(c)).json().sessionId
  return { c, s, x: await f.open(c, s) }
}

test("joined established sockets recover database-only ending failures through the bounded sweep without reopening providers", async (t) => {
  for (const mode of ["requestEnd", "settle", "expiry"])
    await t.test(mode, async (t) => {
      const f = await fixture(t),
        { c, s, x } = await admitted(f)
      const a = await x.activity()
      x.pcm(a)
      x.send({ type: "activity.end", activityId: a.activityId })
      await until(() => f.provider.transcriptions.length === 1)
      const owner = await f.store.provisionAccount("user_api_alice")
      const method = mode === "requestEnd" ? "requestEnd" : "settle"
      const original = f.store.voice[method].bind(f.store.voice)
      let available = false,
        attempts = 0,
        confirmed = false
      f.store.voice[method] = async (...args) => {
        attempts++
        if (!available) throw new Error("PRIVATE_DATABASE_FAILURE_CANARY")
        return original(...args)
      }
      const confirm = f.store.voice.settle.bind(f.store.voice)
      f.store.voice.settle = async (...args) => {
        const result = await confirm(...args)
        confirmed = true
        return result
      }
      x.send({ type: "session.stop" })
      await until(() => attempts > 0 && x.ws.readyState === WebSocket.CLOSED)
      assert.equal(f.provider.responses[0].opts.signal.aborted, true)
      assert.ok(f.provider.responses[0].closeCalls >= 1)
      assert.ok(await f.store.commands.activeOperation(owner.id, c))
      const closes = f.provider.responses[0].closeCalls
      if (mode === "expiry") {
        await f.pool.query(
          "UPDATE voice_sessions SET created_at=clock_timestamp()-interval '10 minutes',join_expires_at=clock_timestamp()-interval '9 minutes',expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
          [s]
        )
        await f.store.voice.recoverExpired(20)
      }
      available = true
      await until(async () => {
        const state = await f.store.voice.get(owner.id, c, s)
        return (
          confirmed &&
          ["ended", "interrupted"].includes(state.status) &&
          attempts >= 2
        )
      })
      assert.equal(await f.store.commands.activeOperation(owner.id, c), null)
      if (mode === "expiry") {
        const state = await f.store.voice.get(owner.id, c, s)
        assert.equal(state.status, "interrupted")
        assert.equal(state.failureCode, "expired")
      }
      assert.equal(f.provider.responses.length, 1)
      assert.equal(f.provider.transcriptions.length, 1)
      assert.equal(f.provider.responses[0].closeCalls, closes)
      assert.ok(!f.logs.join("").includes("PRIVATE_DATABASE_FAILURE_CANARY"))
      await f.app.close()
    })
})

test("a failed provider join never becomes a database-only recovery receipt", async (t) => {
  const f = await fixture(t, {
    fake: { closeFailure: true },
    allowCloseFailure: true,
  })
  const { c, s, x } = await admitted(f)
  await x.activity()
  let settlements = 0
  const settle = f.store.voice.settle.bind(f.store.voice)
  f.store.voice.settle = async (...args) => {
    settlements++
    return settle(...args)
  }
  x.send({ type: "session.stop" })
  await until(() => x.ws.readyState === WebSocket.CLOSED)
  await delay(1200)
  assert.equal(settlements, 0)
  const owner = await f.store.provisionAccount("user_api_alice")
  assert.equal((await f.store.voice.get(owner.id, c, s)).status, "ending")
  assert.ok(await f.store.commands.activeOperation(owner.id, c))
  await assert.rejects(f.app.close())
})

test("replaying a previously skipped request fences the active epoch before its first durable registration", async (t) => {
  const f = await fixture(t),
    { c, s, x } = await admitted(f)
  await x.activity()
  const blocker = randomUUID(),
    skipped = randomUUID(),
    current = randomUUID()
  const blocked = deferred(),
    replayed = deferred()
  t.after(() => {
    blocked.resolve()
    replayed.resolve()
  })
  const register = f.store.voice.registerActivity.bind(f.store.voice)
  let waiting = false,
    replayWaiting = false,
    skippedCalls = 0
  f.store.voice.registerActivity = async (...args) => {
    if (args.at(-1) === blocker) {
      waiting = true
      await blocked.promise
    }
    if (args.at(-1) === skipped) {
      skippedCalls++
      replayWaiting = true
      await replayed.promise
    }
    return register(...args)
  }
  x.send({ type: "activity.start", clientRequestId: blocker })
  await until(() => waiting)
  x.send({ type: "activity.start", clientRequestId: skipped })
  const currentActivity = x.activity(current)
  let controlsReceived = false
  x.ws.once("pong", () => {
    controlsReceived = true
  })
  x.ws.ping()
  await until(() => controlsReceived)
  blocked.resolve()
  await currentActivity
  assert.equal(skippedCalls, 0)
  assert.equal(f.provider.responses.length, 2)
  assert.equal(f.provider.responses[1].opts.signal.aborted, false)
  const replacement = x.activity(skipped)
  await until(() => replayWaiting)
  assert.equal(f.provider.responses[1].opts.signal.aborted, true)
  replayed.resolve()
  await replacement
  assert.equal(skippedCalls, 1)
  assert.equal(f.provider.responses.length, 3)
  // An actually registered old request is a replay and leaves the new epoch intact.
  x.send({ type: "activity.start", clientRequestId: current })
  await until(
    () =>
      x.frames.filter(
        (frame) =>
          frame.type === "activity.registered" &&
          frame.activity.clientRequestId === current
      ).length === 2
  )
  assert.equal(f.provider.responses[2].opts.signal.aborted, false)
  assert.equal(f.provider.responses.length, 3)
  x.send({ type: "session.stop" })
  await until(
    async () => (await f.request("GET", f.path(c, s))).json().status === "ended"
  )
})

test("shutdown joins an in-flight database-only recovery once and accepts its confirmed settlement", async (t) => {
  const f = await fixture(t),
    { x } = await admitted(f)
  await x.activity()
  const barrier = deferred()
  t.after(() => barrier.resolve())
  const settle = f.store.voice.settle.bind(f.store.voice)
  let attempts = 0,
    retrying = false
  f.store.voice.settle = async (...args) => {
    attempts++
    if (attempts === 1) throw new Error("PRIVATE_DATABASE_FAILURE_CANARY")
    retrying = true
    await barrier.promise
    return settle(...args)
  }
  x.send({ type: "session.stop" })
  await until(() => retrying)
  const closes = f.provider.responses[0].closeCalls
  let closed = false
  const closing = f.app.close().then(() => {
    closed = true
  })
  await delay(20)
  assert.equal(closed, false)
  assert.equal(attempts, 2)
  barrier.resolve()
  await closing
  assert.equal(closed, true)
  assert.equal(attempts, 2)
  assert.equal(f.provider.responses[0].closeCalls, closes)
})

test("persistent database settlement failure stays visible after all established socket resources join", async (t) => {
  const f = await fixture(t, { allowCloseFailure: true }),
    { c, s, x } = await admitted(f)
  await x.activity()
  let attempts = 0
  f.store.voice.settle = async () => {
    attempts++
    throw new Error("PRIVATE_DATABASE_FAILURE_CANARY")
  }
  x.send({ type: "session.stop" })
  await until(() => attempts > 0 && x.ws.readyState === WebSocket.CLOSED)
  assert.equal(f.provider.responses[0].opts.signal.aborted, true)
  await assert.rejects(f.app.close())
  const owner = await f.store.provisionAccount("user_api_alice")
  assert.ok(await f.store.commands.activeOperation(owner.id, c))
  assert.equal((await f.store.voice.get(owner.id, c, s)).status, "ending")
  assert.equal(f.provider.responses.length, 1)
  assert.ok(!f.logs.join("").includes("PRIVATE_DATABASE_FAILURE_CANARY"))
})
