import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import process from "node:process"
import { Queue } from "bullmq"
import { Redis } from "ioredis"
import { ConversationStore, migrateDatabase } from "@conversations/database"
import { TEXT_GENERATION_QUEUE } from "@conversations/shared"
import { redisConnectionOptions } from "@conversations/service-runtime"
import { createTestDatabase } from "../../../packages/database/test/database-fixture.mjs"
import { createTextRuntime, relayTextHandoffs } from "../dist/text-runtime.js"

async function until(check) {
  const deadline = Date.now() + 10000
  while (Date.now() < deadline) {
    if (await check()) return
    await delay(20)
  }
  throw new Error("Queue snapshot recovery deadline")
}

async function setup(t) {
  const database = await createTestDatabase()
  const redisUrl = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56379"
  const prefix = "queue_rollback_" + randomUUID().replaceAll("-", "")
  const connection = redisConnectionOptions(redisUrl)
  const redis = new Redis({ ...connection, maxRetriesPerRequest: 1 })
  redis.on("error", () => {})
  const runtimes = new Set(),
    queues = new Set()
  async function stop(runtime) {
    runtimes.delete(runtime)
    await runtime.stopIntake()
    await runtime.close()
  }
  t.after(async () => {
    try {
      for (const runtime of runtimes) await stop(runtime)
      for (const queue of queues) await queue.close()
      const keys = await redis.keys(prefix + ":*")
      if (keys.length) await redis.del(...keys)
    } finally {
      redis.disconnect()
      await database.close()
    }
  })
  await redis.ping()
  await migrateDatabase(database.pool)
  const store = new ConversationStore(database.pool)
  const owner = await store.provisionAccount("user_queue_snapshot")
  const conversation = await store.createConversation(owner.id)
  const queue = new Queue(TEXT_GENERATION_QUEUE, { prefix, connection })
  queues.add(queue)
  await queue.waitUntilReady()
  const provider = {
    available: true,
    calls: 0,
    async *stream() {
      this.calls++
      yield "Snapshot-safe answer."
    },
  }
  async function start() {
    const runtime = createTextRuntime({
      store,
      redisUrl,
      prefix,
      provider,
      timeoutMs: 1000,
    })
    runtimes.add(runtime)
    runtime.start()
    await until(async () => {
      try {
        await runtime.check()
        return true
      } catch {
        return false
      }
    })
    return runtime
  }
  async function snapshot() {
    const entries = []
    for (const key of await redis.keys(prefix + ":*")) {
      const ttl = await redis.pttl(key)
      entries.push({
        key,
        encoded: await redis.dumpBuffer(key),
        expiresAt: ttl < 0 ? 0 : Date.now() + ttl,
      })
    }
    return async () => {
      const keys = await redis.keys(prefix + ":*")
      if (keys.length) await redis.del(...keys)
      for (const { key, encoded, expiresAt } of entries) {
        if (encoded && (!expiresAt || expiresAt > Date.now()))
          await redis.restore(key, expiresAt, encoded, "REPLACE", "ABSTTL")
      }
    }
  }
  const submit = () =>
    store.commands.submitText(
      owner.id,
      conversation.id,
      randomUUID(),
      "Keep this durable turn"
    )
  const operation = async (id) =>
    (await database.pool.query("SELECT * FROM operations WHERE id=$1", [id]))
      .rows[0]
  return {
    ...database,
    store,
    owner,
    conversation,
    queue,
    provider,
    start,
    stop,
    snapshot,
    submit,
    operation,
  }
}

test("restoring a waiting BullMQ snapshot after completion does not execute its provider or append history twice", async (t) => {
  const f = await setup(t)
  const admitted = await f.submit()
  await relayTextHandoffs(f.store, f.queue)
  assert.equal(await f.queue.getWaitingCount(), 1)
  const restore = await f.snapshot()
  const first = await f.start()
  await until(
    async () =>
      (await f.operation(admitted.operationId)).status === "completed" &&
      (await f.queue.getJob(admitted.operationId))
        .getState()
        .then((s) => s === "completed")
  )
  await f.stop(first)
  const original = await f.store.listMessages(f.owner.id, f.conversation.id)
  assert.equal(f.provider.calls, 1)
  await restore()
  assert.equal(await f.queue.getWaitingCount(), 1)
  const second = await f.start()
  await until(async () =>
    (await f.queue.getJob(admitted.operationId))
      .getState()
      .then((s) => s === "completed")
  )
  await f.stop(second)
  assert.equal(f.provider.calls, 1)
  assert.deepEqual(
    await f.store.listMessages(f.owner.id, f.conversation.id),
    original
  )
  assert.equal(
    (
      await f.pool.query(
        "SELECT count(*)::int n FROM handoffs WHERE type='operation.completed'"
      )
    ).rows[0].n,
    1
  )
})

test("restoring a pre-enqueue snapshot loses only ephemeral work; durable expiry interrupts it and ordinary retry succeeds", async (t) => {
  const f = await setup(t)
  const restoreEmpty = await f.snapshot()
  const admitted = await f.submit()
  await relayTextHandoffs(f.store, f.queue)
  assert.equal(await f.queue.getWaitingCount(), 1)
  const handoff = (
    await f.pool.query(
      "SELECT delivered_at FROM handoffs WHERE kind='job' AND operation_id=$1",
      [admitted.operationId]
    )
  ).rows[0]
  assert.ok(handoff.delivered_at)
  await restoreEmpty()
  assert.equal(await f.queue.getJob(admitted.operationId), undefined)
  await relayTextHandoffs(f.store, f.queue)
  assert.equal(await f.queue.getWaitingCount(), 0)
  // Advance only this synthetic operation's fixed deadline rather than waiting
  // five minutes; the real runtime's recovery loop performs the interruption.
  await f.pool.query(
    "UPDATE operations SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
    [admitted.operationId]
  )
  const runtime = await f.start()
  await until(
    async () =>
      (await f.operation(admitted.operationId)).status === "interrupted"
  )
  assert.equal(f.provider.calls, 0)
  assert.equal(
    (await f.operation(admitted.operationId)).failure_code,
    "expired"
  )
  const retry = await f.store.commands.retry(
    f.owner.id,
    f.conversation.id,
    admitted.operationId,
    randomUUID()
  )
  await until(
    async () => (await f.operation(retry.operationId)).status === "completed"
  )
  await f.stop(runtime)
  assert.equal(f.provider.calls, 1)
  assert.notEqual(retry.operationId, admitted.operationId)
  const messages = await f.store.listMessages(f.owner.id, f.conversation.id)
  assert.equal(messages.filter((m) => m.role === "user").length, 1)
  assert.equal(messages.filter((m) => m.state === "interrupted").length, 1)
  assert.equal(
    messages.filter((m) => m.role === "assistant" && m.state === "completed")
      .length,
    1
  )
})
