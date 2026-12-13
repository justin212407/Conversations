import assert from "node:assert/strict"
import { test } from "node:test"
import { URL } from "node:url"
import { WebSocket } from "ws"
import { fixture, until, origin } from "./realtime-fixture.mjs"
import { listenerPorts } from "../../api/test/fixtures/listener-ports.mjs"
const { fetch } = globalThis

const rejected = (url) =>
  new Promise((resolve, reject) => {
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
test("split history gateway uses private authenticated API and preserves public upgrade/reconnect", async (t) => {
  const [apiOperations, apiPublic, rtOperations, rtPublic] =
    await listenerPorts(4)
  const environment = (PORT, PUBLIC_PORT) => ({
    HOST: "127.0.0.1",
    PORT: String(PORT),
    PUBLIC_PORT: String(PUBLIC_PORT),
    LOG_LEVEL: "silent",
    METRICS_BEARER_TOKEN: "m".repeat(43),
  })
  const f = await fixture(t, {
    environment: environment(apiOperations, apiPublic),
    realtimeEnvironment: environment(rtOperations, rtPublic),
  })
  const conversation = await f.create()
  const issued = await f.ticket(conversation.id)
  const wrong = new URL(issued.url)
  wrong.port = String(rtOperations)
  assert.equal(await rejected(wrong.href), 404)
  const ws = new WebSocket(issued.url, { origin }),
    frames = []
  ws.on("error", () => {})
  ws.on("message", (raw) => frames.push(JSON.parse(raw.toString())))
  t.after(() => ws.terminate())
  await until(() => frames.some((frame) => frame.type === "connection.ready"))
  const grant = frames[0]
  const body = JSON.stringify({ connectionId: grant.connectionId })
  const headers = {
    "content-type": "application/json",
    authorization: "Bearer " + f.config.REALTIME_INTERNAL_SECRET,
  }
  assert.equal(
    (
      await fetch(
        "http://127.0.0.1:" + apiPublic + "/internal/realtime/check",
        { method: "POST", headers, body }
      )
    ).status,
    404
  )
  assert.equal(
    (
      await fetch(
        "http://127.0.0.1:" + apiOperations + "/internal/realtime/check",
        { method: "POST", headers, body }
      )
    ).status,
    200
  )
  assert.equal(
    (
      await fetch(
        "http://127.0.0.1:" + apiOperations + "/internal/realtime/check",
        {
          method: "POST",
          headers: { ...headers, authorization: "Bearer " + "m".repeat(43) },
          body,
        }
      )
    ).status,
    401
  )
  for (const name of ["health/ready", "metrics"])
    assert.equal(
      (await fetch("http://127.0.0.1:" + rtPublic + "/" + name)).status,
      404
    )
  assert.equal(
    (await fetch("http://127.0.0.1:" + rtOperations + "/health/ready")).status,
    200
  )
  ws.terminate()
  await f.restart()
  const reconnected = await f.open(conversation.id)
  assert.equal(reconnected.frames[0].conversationId, conversation.id)
  reconnected.ws.terminate()
  for (const value of [
    issued.ticket,
    f.tokens.alice,
    f.config.REALTIME_INTERNAL_SECRET,
  ])
    assert.ok(!f.logs.join("").includes(value))
})
