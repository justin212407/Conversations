import assert from "node:assert/strict"
import { createServer } from "node:http"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { test } from "node:test"
import { WebSocket } from "ws"
import { loadRealtimeConfig } from "@conversations/service-runtime"
import { createGateway } from "../dist/gateway.js"

const secret = "S".repeat(43)
const origin = "https://workspace.example"
const ticket = "T".repeat(43)
const redisUrl = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56379"

async function startDelayedApi(redeemDelayMs, healthDelayMs = 0) {
  let redeemCalls = 0
  const server = createServer((req, res) => {
    if (req.url === "/health/ready") {
      req.resume()
      const timer = setTimeout(() => {
        if (res.writableEnded) return
        res.writeHead(200, { "content-type": "application/json" })
        res.end(JSON.stringify({ status: "ok" }))
      }, healthDelayMs)
      res.on("close", () => clearTimeout(timer))
      return
    }
    if (req.url === "/internal/realtime/redeem") {
      redeemCalls += 1
      req.resume()
      const timer = setTimeout(() => {
        if (res.writableEnded) return
        res.writeHead(200, { "content-type": "application/json" })
        res.end(
          JSON.stringify({
            connectionId: randomUUID(),
            accountId: randomUUID(),
            conversationId: randomUUID(),
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          })
        )
      }, redeemDelayMs)
      res.on("close", () => clearTimeout(timer))
      return
    }
    if (req.url === "/internal/realtime/release") {
      req.resume()
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ released: true }))
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  return {
    url: `http://127.0.0.1:${address.port}`,
    redeemCalls: () => redeemCalls,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

async function waitReady(gateway) {
  const end = Date.now() + 5000
  let lastErr = null
  while (Date.now() < end) {
    try {
      await gateway.check()
      return
    } catch (err) {
      lastErr = err
      await delay(25)
    }
  }
  throw new Error(
    `Gateway did not become ready: ${lastErr?.message ?? lastErr}`
  )
}

async function attemptUpgrade(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/v1/connect?ticket=${ticket}`,
      {
        headers: { origin },
      }
    )
    ws.on("unexpected-response", (_req, res) => {
      res.resume()
      ws.terminate()
      resolve({ status: res.statusCode })
    })
    ws.on("open", () => {
      ws.close(1000)
      resolve({ status: 101 })
    })
    ws.on("error", () => {})
    setTimeout(() => {
      ws.terminate()
      reject(new Error("Upgrade attempt timed out"))
    }, 5000).unref()
  })
}

test("createGateway honors configured REALTIME_API_TIMEOUT_MS and healthTimeoutMs", async (t) => {
  const api = await startDelayedApi(250, 0)
  t.after(() => api.close())

  // 1. Short redeem timeout (100ms < 250ms API delay) fails closed with 503
  const shortServer = createServer()
  const shortConfig = loadRealtimeConfig({
    NODE_ENV: "production",
    REALTIME_INTERNAL_SECRET: secret,
    REALTIME_PUBLIC_URL: "wss://realtime.example/v1/connect",
    REALTIME_API_URL: api.url,
    REALTIME_ALLOW_PRIVATE_HTTP: "true",
    CLERK_AUTHORIZED_PARTIES: origin,
    REALTIME_API_TIMEOUT_MS: "100",
  })
  const shortGateway = createGateway({
    server: shortServer,
    redisUrl,
    config: shortConfig,
    healthTimeoutMs: 1000,
  })
  t.after(async () => {
    await shortGateway.close()
    await new Promise((resolve) => shortServer.close(resolve))
  })
  await new Promise((resolve) => shortServer.listen(0, "127.0.0.1", resolve))
  await waitReady(shortGateway)
  const shortResult = await attemptUpgrade(shortServer.address().port)
  assert.equal(shortResult.status, 503)

  // 2. Sufficient redeem timeout (1000ms > 250ms API delay) completes redeem & upgrades (101)
  const longServer = createServer()
  const longConfig = loadRealtimeConfig({
    NODE_ENV: "production",
    REALTIME_INTERNAL_SECRET: secret,
    REALTIME_PUBLIC_URL: "wss://realtime.example/v1/connect",
    REALTIME_API_URL: api.url,
    REALTIME_ALLOW_PRIVATE_HTTP: "true",
    CLERK_AUTHORIZED_PARTIES: origin,
    REALTIME_API_TIMEOUT_MS: "1000",
  })
  const longGateway = createGateway({
    server: longServer,
    redisUrl,
    config: longConfig,
    healthTimeoutMs: 1000,
  })
  t.after(async () => {
    await longGateway.close()
    await new Promise((resolve) => longServer.close(resolve))
  })
  await new Promise((resolve) => longServer.listen(0, "127.0.0.1", resolve))
  await waitReady(longGateway)
  const longResult = await attemptUpgrade(longServer.address().port)
  assert.equal(longResult.status, 101)
  assert.equal(api.redeemCalls(), 2)

  // 3. Health readiness probe honors healthTimeoutMs against delayed API /health/ready
  const slowHealthApi = await startDelayedApi(0, 250)
  t.after(() => slowHealthApi.close())
  const slowServer = createServer()
  const slowGateway = createGateway({
    server: slowServer,
    redisUrl,
    config: loadRealtimeConfig({
      NODE_ENV: "production",
      REALTIME_INTERNAL_SECRET: secret,
      REALTIME_PUBLIC_URL: "wss://realtime.example/v1/connect",
      REALTIME_API_URL: slowHealthApi.url,
      REALTIME_ALLOW_PRIVATE_HTTP: "true",
      CLERK_AUTHORIZED_PARTIES: origin,
    }),
    healthTimeoutMs: 100,
  })
  t.after(async () => {
    await slowGateway.close()
    await new Promise((resolve) => slowServer.close(resolve))
  })
  await new Promise((resolve) => slowServer.listen(0, "127.0.0.1", resolve))
  await delay(150)
  await assert.rejects(() => slowGateway.check())
})
