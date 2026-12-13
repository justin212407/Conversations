import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { URL } from "node:url"
import { WebSocket } from "ws"
import { fixture, origin, until } from "./fixtures/voice-fixture.mjs"
import { listenerPorts } from "./fixtures/listener-ports.mjs"
const { fetch } = globalThis

async function denied(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { origin })
    ws.on("error", () => {})
    ws.on("unexpected-response", (_request, response) => {
      response.resume()
      ws.terminate()
      resolve(response.statusCode)
    })
    ws.on("open", () => {
      ws.terminate()
      reject(new Error("Wrong listener accepted upgrade"))
    })
  })
}
test("split API keeps signed REST/voice public, operations private and OpenAPI accurate", async (t) => {
  const [operations, application] = await listenerPorts()
  const f = await fixture(t, {
    environment: {
      HOST: "127.0.0.1",
      PORT: String(operations),
      PUBLIC_PORT: String(application),
      METRICS_BEARER_TOKEN: "m".repeat(43),
    },
  })
  const publicUrl = "http://127.0.0.1:" + application
  const privateUrl = "http://127.0.0.1:" + operations
  const signed = { authorization: "Bearer " + f.tokens.alice }
  const c = await fetch(publicUrl + "/v1/conversations", {
    method: "POST",
    headers: { ...signed, "content-type": "application/json" },
    body: JSON.stringify({ title: "Split listener history" }),
  })
  assert.equal(c.status, 201)
  const conversation = await c.json()
  assert.equal(
    (await fetch(privateUrl + "/v1/conversations", { headers: signed })).status,
    404
  )
  const document = await (await fetch(publicUrl + "/openapi.json")).json()
  assert.ok(
    Object.keys(document.paths).some((path) => path.includes("voice-sessions"))
  )
  assert.ok(
    Object.keys(document.paths).every(
      (path) =>
        path !== "/metrics" &&
        !path.startsWith("/health/") &&
        !path.startsWith("/internal/")
    )
  )
  assert.equal((await fetch(privateUrl + "/openapi.json")).status, 404)
  assert.deepEqual(Object.keys(document.components.securitySchemes), [
    "ClerkBearer",
  ])
  for (const path of [
    "/health/live",
    "/health/ready",
    "/metrics",
    "/internal/realtime/redeem",
  ])
    assert.equal(
      (
        await fetch(publicUrl + path, {
          headers: {
            authorization: "Bearer " + "m".repeat(43),
            host: "private",
            "x-forwarded-host": "private",
          },
        })
      ).status,
      404
    )
  for (const url of [
    "/health/ready",
    "/%68ealth/ready",
    "/internal/realtime/redeem",
  ])
    assert.equal(
      (
        await fetch(publicUrl + url, {
          method: "OPTIONS",
          headers: {
            origin,
            "access-control-request-method": "POST",
          },
        })
      ).status,
      404
    )
  assert.equal(
    (
      await fetch(publicUrl + "/v1/conversations", {
        method: "OPTIONS",
        headers: {
          origin,
          "access-control-request-method": "POST",
        },
      })
    ).status,
    204
  )
  assert.equal(
    (await fetch(privateUrl + "/metrics", { headers: signed })).status,
    401
  )
  assert.equal(
    (
      await fetch(privateUrl + "/metrics", {
        headers: { authorization: "Bearer " + "m".repeat(43) },
      })
    ).status,
    200
  )
  const admitted = await f.start(conversation.id, randomUUID())
  assert.equal(admitted.statusCode, 201)
  const issued = (
    await f.ticket(conversation.id, admitted.json().sessionId)
  ).json()
  const wrong = new URL(issued.url)
  wrong.port = String(operations)
  assert.equal(await denied(wrong.href), 404)
  // The wrong listener did not consume the ticket; the same real voice upgrade succeeds.
  const client = await f.open(conversation.id, admitted.json().sessionId, {
    issued,
  })
  assert.ok(client.frames.some((frame) => frame.type === "session.ready"))
  assert.equal(f.provider.responses.length, 0)
  const activity = await client.activity()
  client.pcm(activity)
  client.send({ type: "activity.end", activityId: activity.activityId })
  await until(() => f.provider.transcriptions.length === 1)
  f.provider.finish(0, "Split listener reply")
  await until(() =>
    client.frames.some((frame) => frame.type === "response.end")
  )
  client.send({
    type: "playback.finished",
    sessionId: admitted.json().sessionId,
    activityId: activity.activityId,
    lastFrame: 1,
  })
  const messagesUrl =
    publicUrl + "/v1/conversations/" + conversation.id + "/messages"
  await until(async () => {
    const history = await (await fetch(messagesUrl, { headers: signed })).json()
    return (
      history.items.length === 2 &&
      history.items.every((message) => message.state === "completed")
    )
  })
  assert.equal(f.provider.responses.length, 1)
  assert.equal(f.provider.transcriptions.length, 1)
  for (const value of [f.tokens.alice, issued.ticket, "m".repeat(43)])
    assert.ok(!f.logs.join("").includes(value))
})
