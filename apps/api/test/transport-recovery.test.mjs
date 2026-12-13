import assert from "node:assert/strict"
import { test } from "node:test"
import { createHash, randomUUID } from "node:crypto"
import { createServer } from "node:http"
import process from "node:process"
import { WebSocket } from "ws"
import { ConversationStore } from "@conversations/database"
import { loadRealtimeConfig } from "@conversations/service-runtime"
import { createRealtimeApi } from "../dist/realtime.js"
import { createVoiceGrants } from "../dist/voice-grants.js"
import { AuthenticationError } from "../dist/auth.js"
import { createGateway } from "../../realtime/dist/gateway.js"
import { fixture, origin, until } from "./fixtures/voice-fixture.mjs"

const digest = (value) => createHash("sha256").update(value).digest("hex")

// Restore the actual serialized Redis value with its original absolute deadline.
// This injects snapshot rollback, not a provider backup/power-on acceptance test.
async function snapshot(redis, key) {
  const encoded = await redis.dumpBuffer(key)
  assert.ok(encoded)
  const expiresAt = Date.now() + (await redis.pttl(key))
  return async () => redis.restore(key, expiresAt, encoded, "REPLACE", "ABSTTL")
}

async function realtimeFixture(t) {
  const config = loadRealtimeConfig({
    NODE_ENV: "test",
    CLERK_AUTHORIZED_PARTIES: origin,
    REALTIME_INTERNAL_SECRET: "a".repeat(43),
    REALTIME_PUBLIC_URL: "ws://localhost:4301/v1/connect",
    REALTIME_REDIS_PREFIX: "rollback_" + randomUUID().replaceAll("-", ""),
  })
  let f
  t.after(async () => {
    if (f?.redis.status === "ready") {
      const keys = await f.redis.keys(config.REALTIME_REDIS_PREFIX + ":*")
      if (keys.length) await f.redis.del(...keys)
    }
  })
  f = await fixture(t, {
    realtime: (store, auth, redis) =>
      createRealtimeApi({ store, auth, redis, config }),
  })
  const api = (store = new ConversationStore(f.pool)) =>
    createRealtimeApi({ redis: f.redis, store, auth: f.auth, config })
  const conversation = await f.create()
  const account = await f.store.provisionAccount("user_api_alice")
  const issued = await api().issue(
    account.id,
    conversation.id,
    origin,
    "Bearer " + f.tokens.alice
  )
  return { ...f, api, config, issued, account, conversation }
}

test("Redis rollback cannot reuse a consumed history ticket through another API instance", async (t) => {
  const f = await realtimeFixture(t)
  const key =
    f.config.REALTIME_REDIS_PREFIX + ":ticket:" + digest(f.issued.ticket)
  const restore = await snapshot(f.redis, key)
  const admitted = await f.api().redeem(f.issued.ticket, origin)
  assert.equal(admitted.conversationId, f.conversation.id)
  await restore()
  await assert.rejects(
    f.api().redeem(f.issued.ticket, origin),
    AuthenticationError
  )
})

test("a real gateway rejects restored released grants and reconnects using a fresh ticket and identical durable history", async (t) => {
  const f = await realtimeFixture(t)
  for (const [role, content] of [
    ["user", "Before recovery"],
    ["assistant", "Durable answer"],
  ]) {
    await f.store.commands.persistFinalMessage(
      f.account.id,
      f.conversation.id,
      { deliveryId: randomUUID(), role, modality: "text", content }
    )
  }
  const original = (
    await f.request(
      "GET",
      "/v1/conversations/" + f.conversation.id + "/snapshot"
    )
  ).json()
  const server = createServer()
  f.config.REALTIME_API_URL = "http://127.0.0.1:" + f.app.server.address().port
  f.config.REALTIME_ACCESS_CHECK_MS = 1000
  const gateway = createGateway({
    server,
    config: f.config,
    redisUrl: process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56379",
  })
  const clients = []
  const open = (issued) => {
    const ws = new WebSocket(issued.url, { origin })
    clients.push(ws)
    ws.on("error", () => {})
    const frames = []
    ws.on("message", (raw) => frames.push(JSON.parse(raw.toString())))
    return { ws, frames }
  }
  const issue = () =>
    f
      .api()
      .issue(
        f.account.id,
        f.conversation.id,
        origin,
        "Bearer " + f.tokens.alice
      )
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject)
      server.listen(0, "127.0.0.1", resolve)
    })
    f.config.REALTIME_PUBLIC_URL =
      "ws://127.0.0.1:" + server.address().port + "/v1/connect"
    await until(async () => {
      try {
        await gateway.check()
        return true
      } catch {
        return false
      }
    })
    const issued = await issue()
    const ticketKey =
      f.config.REALTIME_REDIS_PREFIX + ":ticket:" + digest(issued.ticket)
    const restoreTicket = await snapshot(f.redis, ticketKey)
    const first = open(issued)
    await until(() =>
      first.frames.some((frame) => frame.type === "connection.ready")
    )
    const [{ id }] = (
      await f.pool.query(
        "SELECT id FROM transport_tickets WHERE ticket_hash=$1",
        [digest(issued.ticket)]
      )
    ).rows
    const grantKey = f.config.REALTIME_REDIS_PREFIX + ":grant:" + digest(id)
    const restoreGrant = await snapshot(f.redis, grantKey)
    await f.api().release(id)
    await restoreGrant()
    await until(() => first.ws.readyState === WebSocket.CLOSED)
    await restoreTicket()
    const replay = open(issued)
    let status
    replay.ws.on("unexpected-response", (_request, response) => {
      status = response.statusCode
      response.resume()
      replay.ws.terminate()
    })
    await until(() => status !== undefined)
    assert.equal(status, 401)
    const second = open(await issue())
    await until(() =>
      second.frames.some((frame) => frame.type === "connection.ready")
    )
    const recovered = (
      await f.request(
        "GET",
        "/v1/conversations/" + f.conversation.id + "/snapshot"
      )
    ).json()
    assert.deepEqual(recovered, original)
    assert.equal(f.provider.responses.length, 0)
  } finally {
    for (const ws of clients) ws.terminate()
    gateway.stop()
    await gateway.close()
    await new Promise((resolve) => server.close(resolve))
    // The fixture's HTTP client is process-global. Drop only this test server's
    // remaining HTTP keepalives after its WebSockets have been joined.
    f.app.server.closeAllConnections()
  }
})

test("concurrent restored copies admit only one history connection and no credentials enter PostgreSQL", async (t) => {
  const f = await realtimeFixture(t)
  const key =
    f.config.REALTIME_REDIS_PREFIX + ":ticket:" + digest(f.issued.ticket)
  const encoded = await f.redis.get(key)
  // Two independent API instances observe the same snapshot, bypassing only
  // GETDEL's protection so the PostgreSQL fence is actually exercised.
  const observed = Object.create(f.redis)
  observed.getdel = async () => encoded
  const api = () =>
    createRealtimeApi({
      redis: observed,
      store: new ConversationStore(f.pool),
      auth: f.auth,
      config: f.config,
    })
  const attempts = await Promise.allSettled([
    api().redeem(f.issued.ticket, origin),
    api().redeem(f.issued.ticket, origin),
  ])
  assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1)
  const denied = attempts.find((r) => r.status === "rejected")
  assert.ok(denied.reason instanceof AuthenticationError)
  const { rows } = await f.pool.query("SELECT * FROM transport_tickets")
  assert.equal(rows.length, 1)
  assert.equal(rows[0].ticket_hash, digest(f.issued.ticket))
  assert.ok(rows[0].consumed_at)
  const persisted = JSON.stringify(rows)
  assert.ok(!persisted.includes(f.issued.ticket))
  assert.ok(!persisted.includes(f.tokens.alice))
  assert.ok(!persisted.includes("Bearer "))
})

test("missing pre-ledger authority fails closed and a fresh ticket remains usable", async (t) => {
  const f = await realtimeFixture(t)
  await f.pool.query("DELETE FROM transport_tickets WHERE ticket_hash=$1", [
    digest(f.issued.ticket),
  ])
  await assert.rejects(
    f.api().redeem(f.issued.ticket, origin),
    AuthenticationError
  )
  const fresh = await f
    .api()
    .issue(f.account.id, f.conversation.id, origin, "Bearer " + f.tokens.alice)
  const admitted = await f.api().redeem(fresh.ticket, origin)
  assert.equal(
    (await f.api().check(admitted.connectionId)).conversationId,
    f.conversation.id
  )
})

test("a lost PostgreSQL consumption acknowledgement does not make the restored ticket reusable", async (t) => {
  const f = await realtimeFixture(t)
  const key =
    f.config.REALTIME_REDIS_PREFIX + ":ticket:" + digest(f.issued.ticket)
  const restore = await snapshot(f.redis, key)
  let uncertain = true
  const pool = new Proxy(f.pool, {
    get(target, name) {
      if (name === "connect")
        return async () => {
          const client = await target.connect()
          return new Proxy(client, {
            get(connection, method) {
              if (method === "query")
                return async (...args) => {
                  const result = await connection.query(...args)
                  if (args[0] === "commit" && uncertain) {
                    uncertain = false
                    throw new Error("Synthetic lost commit acknowledgement")
                  }
                  return result
                }
              const value = Reflect.get(connection, method)
              return typeof value === "function"
                ? value.bind(connection)
                : value
            },
          })
        }
      const value = Reflect.get(target, name)
      return typeof value === "function" ? value.bind(target) : value
    },
  })
  // verify() also owns a transaction: fail the consumption commit specifically.
  const store = new ConversationStore(pool)
  const verifyScope = f.store.authorizeSubscription.bind(f.store)
  store.authorizeSubscription = verifyScope
  await assert.rejects(
    f.api(store).redeem(f.issued.ticket, origin),
    /Synthetic lost commit acknowledgement/
  )
  assert.equal(uncertain, false)
  await restore()
  await assert.rejects(
    f.api().redeem(f.issued.ticket, origin),
    AuthenticationError
  )
  const { rows } = await f.pool.query(
    "SELECT consumed_at FROM transport_tickets WHERE ticket_hash=$1",
    [digest(f.issued.ticket)]
  )
  assert.ok(rows[0].consumed_at)
})

test("Redis rollback cannot revive an acknowledged released history connection", async (t) => {
  const f = await realtimeFixture(t)
  const admitted = await f.api().redeem(f.issued.ticket, origin)
  const key =
    f.config.REALTIME_REDIS_PREFIX + ":grant:" + digest(admitted.connectionId)
  const restore = await snapshot(f.redis, key)
  assert.equal(
    (await f.api().check(admitted.connectionId)).conversationId,
    f.conversation.id
  )
  await f.api().release(admitted.connectionId)
  await restore()
  await assert.rejects(
    f.api().check(admitted.connectionId),
    AuthenticationError
  )
})

test("Redis rollback cannot reuse a consumed audio ticket before the voice owner claim", async (t) => {
  const f = await fixture(t)
  const conversation = await f.create()
  const session = (await f.start(conversation.id)).json()
  const issued = (await f.ticket(conversation.id, session.sessionId)).json()
  const grants = () =>
    createVoiceGrants({
      redis: f.redis,
      store: f.store,
      auth: f.auth,
      config: f.config,
    })
  const key = f.config.redisPrefix + ":audio-ticket:" + digest(issued.ticket)
  const restore = await snapshot(f.redis, key)
  const first = await grants().redeem(issued.ticket, origin)
  assert.equal(first.sessionId, session.sessionId)
  assert.equal(
    (
      await f.store.voice.get(
        first.accountId,
        first.conversationId,
        first.sessionId
      )
    ).status,
    "starting"
  )
  await restore()
  await assert.rejects(
    grants().redeem(issued.ticket, origin),
    AuthenticationError
  )
  assert.equal(f.provider.responses.length, 0)
})
