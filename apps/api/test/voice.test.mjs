import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { WebSocket } from "ws"
import { URL } from "node:url"
import { Buffer } from "node:buffer"
import { createVoiceRelay } from "../dist/voice.js"
import { fixture, until, deferred, origin } from "./fixtures/voice-fixture.mjs"

const terminal = (session) =>
  ["ended", "failed", "interrupted"].includes(session.status)
async function messages(f, c) {
  return (await f.request("GET", "/v1/conversations/" + c + "/messages")).json()
    .items
}
async function session(f, c, s) {
  return (await f.request("GET", f.path(c, s))).json()
}
async function admitted(f) {
  const conversation = await f.create()
  const r = await f.start(conversation.id)
  assert.equal(r.statusCode, 201, r.body)
  return { c: conversation.id, s: r.json().sessionId }
}
async function denied(url, customOrigin = origin) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { origin: customOrigin })
    let status
    ws.on("error", () => {})
    ws.on("unexpected-response", (_req, res) => {
      status = res.statusCode
      res.resume()
      ws.terminate()
    })
    ws.on("open", () => {
      ws.terminate()
      reject(new Error("Unexpected authorized audio upgrade"))
    })
    ws.on("close", () => resolve(status))
  })
}

async function malformedHandshake(issued) {
  const { createConnection } = await import("node:net")
  const url = new URL(issued.url),
    socket = createConnection({ host: "127.0.0.1", port: Number(url.port) })
  socket.on("error", () => {})
  const closed = new Promise((resolve) => socket.once("close", resolve))
  socket.on("data", () => {})
  socket.write(
    "GET " +
      url.pathname +
      url.search +
      " HTTP/1.1\r\nHost: localhost\r\nOrigin: " +
      origin +
      "\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: invalid-key\r\n\r\n"
  )
  await closed
}

test("voice REST admission is owned, strict, idempotent, excludes text and advertises only real routes", async (t) => {
  const f = await fixture(t),
    c = (await f.create()).id,
    requestId = randomUUID()
  const first = await f.start(c, requestId)
  assert.equal(first.statusCode, 201)
  assert.deepEqual((await f.start(c, requestId)).json(), first.json())
  assert.equal((await f.start(c, randomUUID(), "bob")).statusCode, 404)
  assert.equal(
    (
      await f.request("POST", f.path(c), {
        clientRequestId: randomUUID(),
        transcript: "forged",
      })
    ).statusCode,
    400
  )
  assert.equal(
    (
      await f.request("POST", "/v1/conversations/" + c + "/messages", {
        clientRequestId: randomUUID(),
        content: "Blocked",
      })
    ).statusCode,
    409
  )
  assert.equal(
    (
      await f.pool.query(
        "SELECT count(*)::int n FROM handoffs WHERE kind='job'"
      )
    ).rows[0].n,
    0
  )
  const doc = (await f.request("GET", "/openapi.json", undefined, null)).json()
  assert.ok(
    doc.paths["/v1/conversations/{id}/voice-sessions/{sessionId}/audio-ticket"]
  )
  assert.ok(doc.paths["/v1/voice/audio"].get.responses["101"])
  assert.ok(!JSON.stringify(first.json()).includes("ownerToken"))
  const stop = await f.request(
    "POST",
    f.path(c, first.json().sessionId) + "/end",
    {}
  )
  assert.equal(stop.statusCode, 200)
  assert.equal(stop.json().status, "ended")
  assert.deepEqual(
    (
      await f.request("POST", f.path(c, first.json().sessionId) + "/end", {})
    ).json(),
    stop.json()
  )
  assert.equal(
    (
      await f.request("POST", "/v1/conversations/" + c + "/messages", {
        clientRequestId: randomUUID(),
        content: "Available",
      })
    ).statusCode,
    202
  )
  assert.equal(f.provider.responses.length, 0)
})

test("missing provider/config rejects new admission and tickets while owned status/Stop remain usable", async (t) => {
  const f = await fixture(t, { disabled: true }),
    c = (await f.create()).id
  const start = await f.start(c)
  assert.equal(start.statusCode, 503)
  assert.equal(start.json().error.code, "VOICE_UNAVAILABLE")
  const owner = await f.store.provisionAccount("user_api_alice")
  const { session: s } = await f.store.voice.start(owner.id, c, randomUUID())
  assert.equal((await f.request("GET", f.path(c, s.sessionId))).statusCode, 200)
  assert.equal((await f.ticket(c, s.sessionId)).statusCode, 503)
  assert.equal(
    (await f.request("POST", f.path(c, s.sessionId) + "/end", {})).json()
      .status,
    "ended"
  )
})

test("audio-ticket issuance provisions its authenticated account once", async (t) => {
  const f = await fixture(t)
  const { c, s } = await admitted(f)
  const provision = f.store.provisionAccount.bind(f.store)
  let provisions = 0
  f.store.provisionAccount = async (subject) => {
    provisions++
    return provision(subject)
  }

  const issued = await f.ticket(c, s)
  assert.equal(issued.statusCode, 201)
  assert.equal(provisions, 1)

  const socket = await f.open(c, s, { issued: issued.json() })
  assert.ok(provisions > 1, "the audio claim still verifies the account")
  assert.equal(f.provider.responses.length, 0)
  socket.ws.close()
  await until(async () => terminal(await session(f, c, s)))
})

test("one-use audio grants bind account, conversation, exact Origin, expiry and a single durable owner", async (t) => {
  const f = await fixture(t),
    { c, s } = await admitted(f)
  assert.equal((await f.ticket(c, s, "bob")).statusCode, 404)
  assert.equal(
    (await f.ticket(c, s, "alice", { origin: "http://evil.invalid" }))
      .statusCode,
    401
  )
  assert.equal(
    (
      await f.request(
        "POST",
        f.path(c, s) + "/audio-ticket",
        { transcript: "forged" },
        "alice",
        { origin }
      )
    ).statusCode,
    400
  )
  const issued = (
    await f.request("POST", f.path(c, s) + "/audio-ticket", {}, "alice", {
      origin,
      host: "evil.example.invalid",
    })
  ).json()
  assert.equal(new URL(issued.url).origin, new URL(f.config.publicUrl).origin)
  assert.ok(Date.parse(issued.expiresAt) <= Date.now() + 30000)
  assert.ok(!issued.url.includes(f.tokens.alice))
  assert.equal(await denied(issued.url, "http://evil.invalid"), 401)
  // Rejected external Origin does not burn an authorized browser's ticket.
  const ws = new WebSocket(issued.url, { origin })
  ws.on("error", () => {})
  f.clients.add(ws)
  await until(() => ws.readyState === WebSocket.OPEN)
  assert.equal(await denied(issued.url), 401)
  assert.equal((await f.ticket(c, s)).statusCode, 401)
  assert.equal(f.provider.responses.length, 0)
  ws.close()
  await until(async () => terminal(await session(f, c, s)))
})

test("two independently minted tickets still claim only one audio owner and no provider work before speech", async (t) => {
  const f = await fixture(t),
    { c, s } = await admitted(f)
  const one = (await f.ticket(c, s)).json(),
    two = (await f.ticket(c, s)).json()
  const connections = [one, two].map((issued) => {
    const ws = new WebSocket(issued.url, { origin })
    f.clients.add(ws)
    ws.on("error", () => {})
    return new Promise((resolve) => {
      ws.on("message", (raw) => {
        if (JSON.parse(raw.toString()).type === "session.ready")
          resolve({ accepted: true, ws })
      })
      ws.on("unexpected-response", (_req, res) => {
        res.resume()
        ws.terminate()
      })
      ws.on("close", () => resolve({ accepted: false, ws }))
    })
  })
  const results = await Promise.all(connections)
  assert.equal(results.filter((x) => x.accepted).length, 1)
  assert.equal(f.provider.responses.length, 0)
  results.find((x) => x.accepted).ws.close()
  await until(async () => terminal(await session(f, c, s)))
})

test("actual audio pipeline saves user before assistant and requires trusted finality plus exact post-seal playout ack", async (t) => {
  const f = await fixture(t, { fake: { holdAsr: true } }),
    { c, s } = await admitted(f)
  const connection = await f.open(c, s),
    a = await connection.activity()
  connection.pcm(a)
  connection.send({ type: "activity.end", activityId: a.activityId })
  await until(() => f.provider.transcriptions.length === 1)
  const response = f.provider.responses[0],
    firstPcm = Buffer.alloc(4800, 3)
  response.opts.onOutput({ type: "audio", frame: 1, pcm: firstPcm })
  firstPcm.fill(9) // A provider cannot mutate audio retained behind the user gate.
  response.opts.onOutput({ type: "transcript", content: "Earlier caption" })
  response.opts.onOutput({
    type: "audio",
    frame: 2,
    pcm: Buffer.alloc(4800, 4),
  })
  response.opts.onOutput({ type: "transcript", content: "First reply" })
  response.result.resolve({ transcript: "First reply", finalFrame: 2 })
  await until(
    async () =>
      (
        await f.pool.query(
          "SELECT final_frame FROM voice_activities WHERE id=$1",
          [a.activityId]
        )
      ).rows[0]?.final_frame === 2
  )
  assert.equal(connection.audio.length, 0)
  assert.ok(
    !connection.frames.some(
      (x) => x.type === "output.caption" || x.type === "response.end"
    )
  )
  assert.equal(
    connection.frames.filter((x) => x.type === "activity.state").at(-1)?.state,
    "transcribing"
  )
  assert.ok((await messages(f, c)).every((m) => m.state === "pending"))
  f.provider.transcriptions[0].job.resolve("Equal utterance")
  await until(() => connection.frames.some((x) => x.type === "response.end"))
  assert.deepEqual(
    connection.audio.map((frame) => [frame.sequence, frame.pcm[0]]),
    [
      [1, 3],
      [2, 4],
    ]
  )
  assert.deepEqual(
    connection.frames
      .filter((x) => x.type === "output.caption")
      .map((x) => x.content),
    ["First reply"]
  )
  assert.deepEqual(
    (await messages(f, c)).map((m) => m.state),
    ["completed", "pending"]
  )
  connection.send({
    type: "playback.finished",
    sessionId: s,
    activityId: a.activityId,
    lastFrame: 2,
  })
  await until(async () =>
    (await messages(f, c)).every((m) => m.state === "completed")
  )
  await until(
    () =>
      connection.frames.filter((x) => x.type === "activity.state").at(-1)
        ?.state === "listening"
  )
  const history = await messages(f, c)
  assert.deepEqual(
    history.map((m) => [m.role, m.content]),
    [
      ["user", "Equal utterance"],
      ["assistant", "First reply"],
    ]
  )
  assert.ok(history.every((m) => m.operationId === null))
  assert.deepEqual(f.provider.responses[0].opts.context, [])
  connection.send({
    type: "playback.finished",
    sessionId: s,
    activityId: a.activityId,
    lastFrame: 2,
  })
  const b = await connection.activity()
  assert.deepEqual(
    f.provider.responses[1].opts.context.map((m) => [m.role, m.content]),
    history.map((m) => [m.role, m.content])
  )
  assert.notEqual(a.activityId, b.activityId)
  connection.pcm(b)
  connection.send({ type: "activity.end", activityId: b.activityId })
  await until(() => f.provider.transcriptions.length === 2)
  f.provider.transcriptions[1].job.resolve("Equal utterance")
  f.provider.finish(1, "Second reply")
  await until(
    () =>
      connection.frames.filter((x) => x.type === "response.end").length === 2
  )
  connection.send({
    type: "playback.finished",
    sessionId: s,
    activityId: b.activityId,
    lastFrame: 1,
  })
  await until(
    async () =>
      (await messages(f, c)).filter((m) => m.state === "completed").length === 4
  )
  const repeated = await messages(f, c)
  assert.equal(repeated[0].content, repeated[2].content)
  assert.notEqual(repeated[0].id, repeated[2].id)
  assert.deepEqual(
    repeated.map((m) => m.sequence),
    [1, 2, 3, 4]
  )
  connection.send({ type: "session.stop" })
  await until(async () => (await session(f, c, s)).status === "ended")
})

test("premature, future, foreign and transcript-bearing playback acknowledgements never complete history", async (t) => {
  for (const mode of ["premature", "future", "foreign", "text"])
    await t.test(mode, async (t) => {
      const f = await fixture(t),
        { c, s } = await admitted(f),
        x = await f.open(c, s),
        a = await x.activity()
      x.pcm(a)
      x.send({ type: "activity.end", activityId: a.activityId })
      await until(() => f.provider.transcriptions.length === 1)
      if (mode !== "premature") {
        f.provider.finish()
        await until(() => x.frames.some((m) => m.type === "response.end"))
      }
      x.send({
        type: "playback.finished",
        sessionId: mode === "foreign" ? randomUUID() : s,
        activityId: a.activityId,
        lastFrame: mode === "future" ? 2 : 1,
        ...(mode === "text" ? { content: "forged transcript" } : {}),
      })
      await until(async () => terminal(await session(f, c, s)))
      const rows = await messages(f, c)
      assert.notEqual(rows[1].state, "completed")
      assert.ok(!rows.some((r) => r.content.includes("forged")))
    })
})

test("barge-in fences delayed ASR and provider output and uses only prior completed PostgreSQL context", async (t) => {
  const f = await fixture(t, { fake: { holdAsr: true, ignoreAbort: true } }),
    { c, s } = await admitted(f)
  const x = await f.open(c, s),
    a = await x.activity()
  x.pcm(a)
  x.send({ type: "activity.end", activityId: a.activityId })
  await until(() => f.provider.transcriptions.length === 1)
  const nextRequest = randomUUID()
  x.send({ type: "activity.start", clientRequestId: nextRequest })
  await until(async () => (await messages(f, c)).length === 4)
  const before = x.audio.length
  f.provider.finish(0, "Must not be saved")
  f.provider.transcriptions[0].job.resolve("Late old user")
  const b = await until(
    () =>
      x.frames.find(
        (m) =>
          m.type === "activity.registered" &&
          m.activity.clientRequestId === nextRequest
      )?.activity
  )
  assert.equal(x.audio.length, before)
  assert.deepEqual(f.provider.responses[1].opts.context, [])
  const old = (await messages(f, c)).slice(0, 2)
  assert.ok(old.every((m) => m.state === "interrupted"))
  assert.ok(!old.some((m) => m.content.includes("Late old")))
  x.pcm(b)
  x.send({ type: "activity.end", activityId: b.activityId })
  await until(() => f.provider.transcriptions.length === 2)
  f.provider.transcriptions[1].job.resolve("Current user")
  f.provider.finish(1, "Current response")
  await until(() =>
    x.frames.some(
      (m) => m.type === "response.end" && m.activityId === b.activityId
    )
  )
  x.send({
    type: "playback.finished",
    sessionId: s,
    activityId: b.activityId,
    lastFrame: 1,
  })
  await until(async () => (await messages(f, c))[3].state === "completed")
})

test("quota/transcription failure cancels provisional response and releases text only after joined cleanup", async (t) => {
  const f = await fixture(t, { fake: { asrFailure: "provider_error" } }),
    { c, s } = await admitted(f)
  const x = await f.open(c, s),
    a = await x.activity()
  x.pcm(a)
  x.send({ type: "activity.end", activityId: a.activityId })
  await until(async () => (await session(f, c, s)).status === "failed")
  assert.ok(f.provider.responses[0].closeCalls > 0)
  assert.ok((await messages(f, c)).every((m) => m.state === "failed"))
  assert.equal(
    (
      await f.request("POST", "/v1/conversations/" + c + "/messages", {
        clientRequestId: randomUUID(),
        content: "Text works",
      })
    ).statusCode,
    202
  )
})

test("cross-process Stop retains ending admission until the actual owner observes it and joins", async (t) => {
  const barrier = deferred(),
    f = await fixture(t, { fake: { closeBarrier: barrier } }),
    { c, s } = await admitted(f)
  t.after(() => barrier.resolve())
  const x = await f.open(c, s)
  await x.activity()
  const second = createVoiceRelay({
    store: f.store,
    redis: f.redis,
    auth: f.auth,
    config: undefined,
    providerFactory: undefined,
  })
  const account = await f.store.provisionAccount("user_api_alice")
  assert.equal((await second.end(account.id, c, s)).status, "ending")
  assert.equal(
    (
      await f.request("POST", "/v1/conversations/" + c + "/messages", {
        clientRequestId: randomUUID(),
        content: "Too early",
      })
    ).statusCode,
    409
  )
  barrier.resolve()
  await until(async () => (await session(f, c, s)).status === "ended")
  await second.close()
})

test("JWT expiry, Redis loss and explicit server shutdown close actual sockets and leave honest terminal history", async (t) => {
  for (const mode of ["JWT", "Redis", "shutdown"])
    await t.test(mode, async (t) => {
      const f = await fixture(t, { tokenSeconds: mode === "JWT" ? 2 : 300 }),
        { c, s } = await admitted(f)
      const x = await f.open(c, s)
      await x.activity()
      if (mode === "Redis") f.redis.disconnect()
      if (mode === "shutdown") await f.app.close()
      const account = await f.store.provisionAccount("user_api_alice")
      await until(async () =>
        terminal(await f.store.voice.get(account.id, c, s))
      )
      await until(() => x.ws.readyState === WebSocket.CLOSED)
      assert.ok(
        (await f.store.listMessages(account.id, c)).every(
          (m) => m.state === "interrupted"
        )
      )
      assert.equal(await f.store.commands.activeOperation(account.id, c), null)
    })
})

test("binary frame replay/gaps and payload injection fail closed without logging capabilities or content", async (t) => {
  for (const mode of ["gap", "replay", "text"])
    await t.test(mode, async (t) => {
      const f = await fixture(t),
        { c, s } = await admitted(f),
        x = await f.open(c, s),
        a = await x.activity()
      if (mode === "text")
        x.send({
          type: "activity.end",
          activityId: a.activityId,
          transcript: "PRIVATE_TRANSCRIPT_CANARY",
        })
      else {
        x.pcm(a, mode === "gap" ? 2 : 1)
        if (mode === "replay") x.pcm(a, 1)
      }
      await until(async () => terminal(await session(f, c, s)))
      const encoded = f.logs.join("")
      for (const canary of [
        f.tokens.alice,
        x.issued.ticket,
        x.issued.url,
        "PRIVATE_TRANSCRIPT_CANARY",
      ])
        assert.ok(!encoded.includes(canary))
    })
})

test("an ASR result with unjoined ownership cannot release ending admission even after response closure", async (t) => {
  const f = await fixture(t, {
    allowCloseFailure: true,
    fake: { asrFailure: "provider_error", asrUnjoined: true },
  })
  const { c, s } = await admitted(f),
    x = await f.open(c, s),
    a = await x.activity()
  x.pcm(a)
  x.send({ type: "activity.end", activityId: a.activityId })
  await until(() => f.provider.transcriptions.length === 1)
  await until(async () => (await session(f, c, s)).status === "ending")
  await until(() => x.ws.readyState === WebSocket.CLOSED)
  assert.ok(f.provider.responses[0].closeCalls > 0)
  assert.equal(
    (
      await f.request("POST", "/v1/conversations/" + c + "/messages", {
        clientRequestId: randomUUID(),
        content: "Still blocked",
      })
    ).statusCode,
    409
  )
  await assert.rejects(f.app.close())
  const owner = await f.store.provisionAccount("user_api_alice")
  assert.ok(await f.store.commands.activeOperation(owner.id, c))
  assert.ok(
    (await f.store.listMessages(owner.id, c)).every(
      (m) => m.state !== "completed"
    )
  )
})

test("a claim resolving after socket disconnect or shutdown is joined and terminalized without opening provider work", async (t) => {
  for (const mode of ["disconnect", "shutdown"])
    await t.test(mode, async (t) => {
      const f = await fixture(t),
        { c, s } = await admitted(f),
        barrier = deferred()
      t.after(() => barrier.resolve())
      const claim = f.store.voice.claim.bind(f.store.voice)
      let committed = false
      f.store.voice.claim = async (...args) => {
        const value = await claim(...args)
        committed = true
        await barrier.promise
        return value
      }
      const issued = (await f.ticket(c, s)).json(),
        ws = new WebSocket(issued.url, { origin })
      ws.on("error", () => {})
      f.clients.add(ws)
      await until(() => committed)
      const close = mode === "shutdown" ? f.app.close() : undefined
      ws.terminate()
      barrier.resolve()
      if (close) await close
      const owner = await f.store.provisionAccount("user_api_alice")
      await until(async () => terminal(await f.store.voice.get(owner.id, c, s)))
      assert.equal(await f.store.commands.activeOperation(owner.id, c), null)
      assert.equal(f.provider.responses.length, 0)
    })
})

test("queued-control flood stays bounded while activity registration is pending and does not start a provider late", async (t) => {
  const f = await fixture(t),
    { c, s } = await admitted(f),
    x = await f.open(c, s),
    barrier = deferred()
  t.after(() => barrier.resolve())
  const register = f.store.voice.registerActivity.bind(f.store.voice)
  let pending = false
  f.store.voice.registerActivity = async (...args) => {
    pending = true
    await barrier.promise
    return register(...args)
  }
  x.send({ type: "activity.start", clientRequestId: randomUUID() })
  await until(() => pending)
  const invalid = JSON.stringify({
    version: 1,
    type: "activity.end",
    activityId: randomUUID(),
  })
  for (let i = 0; i < 4100; i++) x.ws.send(invalid)
  await until(() => x.ws.readyState === WebSocket.CLOSED)
  barrier.resolve()
  await until(async () => terminal(await session(f, c, s)))
  assert.equal(f.provider.responses.length, 0)
  assert.ok((await messages(f, c)).every((m) => m.state !== "completed"))
})

test("twenty pending claimed upgrades consume capacity before their handshakes finish", async (t) => {
  const f = await fixture(t),
    barrier = deferred()
  t.after(() => barrier.resolve())
  const claim = f.store.voice.claim.bind(f.store.voice)
  let pending = 0
  f.store.voice.claim = async (...args) => {
    const value = await claim(...args)
    pending++
    await barrier.promise
    return value
  }
  const work = await Promise.all(
    Array.from({ length: 21 }, async () => {
      const { c, s } = await admitted(f)
      return { c, s, ticket: (await f.ticket(c, s)).json() }
    })
  )
  const sockets = work.slice(0, 20).map(({ ticket }) => {
    const ws = new WebSocket(ticket.url, { origin })
    ws.on("error", () => {})
    f.clients.add(ws)
    return ws
  })
  await until(() => pending === 20)
  assert.equal(await denied(work[20].ticket.url), 503)
  assert.equal(pending, 20)
  assert.equal(f.provider.responses.length, 0)
  barrier.resolve()
  await until(() => sockets.every((ws) => ws.readyState === WebSocket.OPEN))
  for (const ws of sockets) ws.close()
})

test("expired unattached and active sessions recover after restart without accepting old callbacks", async (t) => {
  const f = await fixture(t),
    one = await admitted(f),
    two = await admitted(f)
  const x = await f.open(two.c, two.s),
    a = await x.activity()
  x.pcm(a)
  for (const s of [one.s, two.s])
    await f.pool.query(
      "UPDATE voice_sessions SET created_at=clock_timestamp()-interval '10 minutes',join_expires_at=clock_timestamp()-interval '9 minutes',expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [s]
    )
  await until(
    async () => (await session(f, one.c, one.s)).status === "interrupted"
  )
  await until(
    async () => (await session(f, two.c, two.s)).status === "interrupted"
  )
  await until(() => x.ws.readyState === WebSocket.CLOSED)
  assert.ok((await messages(f, two.c)).every((m) => m.state === "interrupted"))
  const next = await f.start(two.c)
  assert.equal(next.statusCode, 201)
  assert.notEqual(next.json().sessionId, two.s)
})

test("activity replay including UUID case aliases never creates another provider or interrupts the current activity", async (t) => {
  const f = await fixture(t),
    { c, s } = await admitted(f),
    x = await f.open(c, s),
    requestId = randomUUID()
  const a = await x.activity(requestId)
  x.send({ type: "activity.start", clientRequestId: requestId.toUpperCase() })
  await until(
    () => x.frames.filter((m) => m.type === "activity.registered").length === 2
  )
  assert.equal(f.provider.responses.length, 1)
  assert.equal(f.provider.responses[0].opts.signal.aborted, false)
  assert.equal(
    x.frames.filter((m) => m.type === "activity.registered")[1].activity
      .activityId,
    a.activityId
  )
  x.pcm(a)
  x.send({ type: "activity.end", activityId: a.activityId.toUpperCase() })
  await until(() => f.provider.transcriptions.length === 1)
  f.provider.finish()
  await until(() => x.frames.some((m) => m.type === "response.end"))
  x.send({
    type: "playback.finished",
    sessionId: s.toUpperCase(),
    activityId: a.activityId.toUpperCase(),
    lastFrame: 1,
  })
  await until(async () => (await messages(f, c))[1].state === "completed")
  const b = await x.activity()
  x.send({ type: "activity.start", clientRequestId: requestId })
  await until(
    () => x.frames.filter((m) => m.type === "activity.registered").length === 4
  )
  assert.equal(f.provider.responses.length, 2)
  assert.equal(f.provider.responses[1].opts.signal.aborted, false)
  x.pcm(b)
})

test("history-purpose tickets and expired or stopped voice grants cannot authorize audio", async (t) => {
  const { createRealtimeApi } = await import("../dist/realtime.js")
  const { loadRealtimeConfig } = await import("@conversations/service-runtime")
  const f = await fixture(t),
    { c, s } = await admitted(f)
  const owner = await f.store.provisionAccount("user_api_alice")
  const prefix = f.config.redisPrefix
  const history = createRealtimeApi({
    redis: f.redis,
    store: f.store,
    auth: f.auth,
    config: loadRealtimeConfig({
      NODE_ENV: "test",
      REALTIME_INTERNAL_SECRET: "a".repeat(43),
      REALTIME_REDIS_PREFIX: prefix,
      CLERK_AUTHORIZED_PARTIES: origin,
    }),
  })
  const old = await history.issue(
    owner.id,
    c,
    origin,
    "Bearer " + f.tokens.alice
  )
  assert.equal(await denied(f.config.publicUrl + "?ticket=" + old.ticket), 401)
  const historyKeys = await f.redis.keys(prefix + ":*")
  assert.equal(historyKeys.length, 1)
  await f.redis.del(...historyKeys)
  const expired = (await f.ticket(c, s)).json()
  const keys = await f.redis.keys(f.config.redisPrefix + ":*")
  assert.equal(keys.length, 1)
  await f.redis.pexpire(keys[0], 1)
  await delay(10)
  assert.equal(await denied(expired.url), 401)
  const stopped = (await f.ticket(c, s)).json()
  await f.request("POST", f.path(c, s) + "/end", {})
  assert.equal(await denied(stopped.url), 401)
  assert.equal(f.provider.responses.length, 0)
})

test("a valid grant with malformed WebSocket handshake observes raw TCP close before releasing its claimed admission", async (t) => {
  const f = await fixture(t),
    { c, s } = await admitted(f),
    issued = (await f.ticket(c, s)).json()
  let serverClosed = false,
    settled = false
  f.app.server.once("connection", (socket) =>
    socket.once("close", () => {
      serverClosed = true
    })
  )
  const settle = f.store.voice.settle.bind(f.store.voice)
  f.store.voice.settle = async (...args) => {
    assert.equal(serverClosed, true)
    settled = true
    return settle(...args)
  }
  await malformedHandshake(issued)
  await until(() => settled)
  assert.equal((await session(f, c, s)).status, "interrupted")
  assert.equal(f.provider.responses.length, 0)
})

test("closed rejected upgrades retain capacity through PG failures then recover only after owned settlement", async (t) => {
  const f = await fixture(t),
    failed = new Set(),
    scopes = [],
    requestEnd = f.store.voice.requestEnd.bind(f.store.voice),
    settle = f.store.voice.settle.bind(f.store.voice)
  let blocked = true
  f.store.voice.requestEnd = async (...args) => {
    if (blocked && scopes.some((s, i) => s.s === args[2] && i % 2 === 0)) {
      failed.add(args[2])
      throw new Error("Synthetic unavailable persistence")
    }
    return requestEnd(...args)
  }
  f.store.voice.settle = async (...args) => {
    if (blocked && scopes.some((s, i) => s.s === args[2] && i % 2 === 1)) {
      failed.add(args[2])
      throw new Error("Synthetic unavailable persistence")
    }
    return settle(...args)
  }
  try {
    for (let i = 0; i < 20; i++) {
      const scope = await admitted(f)
      scopes.push(scope)
      await malformedHandshake((await f.ticket(scope.c, scope.s)).json())
    }
    await until(() => failed.size === 20)
    const next = await admitted(f),
      issued = (await f.ticket(next.c, next.s)).json()
    assert.equal(await denied(issued.url), 503)
    assert.equal(f.provider.responses.length, 0)
    assert.equal(f.provider.transcriptions.length, 0)
    // Recovery may terminalize a failed receipt before its retry. Its old token
    // must confirm that immutable expiry result rather than overwrite it.
    await f.pool.query(
      "UPDATE voice_sessions SET created_at=clock_timestamp()-interval '10 minutes',join_expires_at=clock_timestamp()-interval '9 minutes',expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [scopes[0].s]
    )
    blocked = false
    await until(async () => {
      for (const scope of scopes)
        if (!terminal(await session(f, scope.c, scope.s))) return false
      return true
    })
    // A new actual upgrade proves process capacity recovered, not just the DB
    // fence. The expired receipt must also be gone for shutdown to succeed.
    const x = await f.open(next.c, next.s)
    assert.equal(x.ws.readyState, WebSocket.OPEN)
    await f.request("POST", f.path(next.c, next.s) + "/end", {})
    assert.equal(
      (await session(f, scopes[0].c, scopes[0].s)).failureCode,
      "expired"
    )
    await f.app.close()
  } finally {
    blocked = false
  }
})

test("persistent rejected-upgrade settlement failure stays visible at shutdown", async (t) => {
  const f = await fixture(t, { allowCloseFailure: true }),
    { c, s } = await admitted(f)
  let attempts = 0
  f.store.voice.settle = async () => {
    attempts++
    throw new Error("Synthetic unavailable persistence")
  }
  await malformedHandshake((await f.ticket(c, s)).json())
  await until(() => attempts >= 2)
  assert.equal((await session(f, c, s)).status, "ending")
  await assert.rejects(f.voice.close(), {
    message: "Voice temporarily unavailable",
  })
  assert.equal(f.provider.responses.length, 0)
  assert.equal(f.provider.transcriptions.length, 0)
})
