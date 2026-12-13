import assert from "node:assert/strict"
import { test } from "node:test"
import { createHash, randomUUID } from "node:crypto"
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  copyFile,
  rm,
} from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import {
  ConversationStore,
  migrateDatabase,
  ResourceNotFound,
  checkDatabaseSchema,
  migrationsFolder,
} from "../dist/index.js"
import { createTestDatabase } from "./database-fixture.mjs"

test("the additive ticket migration upgrades the five-migration voice ledger without changing durable history", async () => {
  const database = await createTestDatabase()
  const folder = await mkdtemp(join(tmpdir(), "transport-ledger-upgrade-"))
  try {
    const journal = JSON.parse(
      await readFile(join(migrationsFolder, "meta/_journal.json"), "utf8")
    )
    await mkdir(join(folder, "meta"))
    const previous = journal.entries.slice(0, 5)
    await writeFile(
      join(folder, "meta/_journal.json"),
      JSON.stringify({ ...journal, entries: previous })
    )
    for (const entry of previous)
      await copyFile(
        join(migrationsFolder, entry.tag + ".sql"),
        join(folder, entry.tag + ".sql")
      )
    await migrateDatabase(database.pool, folder)
    const store = new ConversationStore(database.pool)
    const owner = await store.provisionAccount("user_ticket_upgrade")
    const conversation = await store.createConversation(owner.id)
    await store.appendMessages(owner.id, conversation.id, [
      {
        role: "user",
        modality: "text",
        content: "History before migration",
        state: "completed",
      },
    ])
    const before = await store.listMessages(owner.id, conversation.id)
    await assert.rejects(checkDatabaseSchema(database.pool))
    await Promise.all([
      migrateDatabase(database.pool),
      migrateDatabase(database.pool),
    ])
    await checkDatabaseSchema(database.pool)
    assert.deepEqual(
      await store.listMessages(owner.id, conversation.id),
      before
    )
    assert.equal(
      (
        await database.pool.query(
          "SELECT count(*)::int n FROM drizzle.__drizzle_migrations"
        )
      ).rows[0].n,
      journal.entries.length
    )
    assert.equal(
      (
        await database.pool.query(
          "SELECT count(*)::int n FROM transport_tickets"
        )
      ).rows[0].n,
      0
    )
  } finally {
    await database.close()
    await rm(folder, { recursive: true, force: true })
  }
})

async function setup(t) {
  const db = await createTestDatabase()
  t.after(() => db.close())
  await Promise.all([migrateDatabase(db.pool), migrateDatabase(db.pool)])
  const store = new ConversationStore(db.pool)
  const owner = await store.provisionAccount("user_transport_owner")
  const other = await store.provisionAccount("user_transport_other")
  const conversation = await store.createConversation(owner.id)
  const ticket = {
    ticketHash: createHash("sha256").update(randomUUID()).digest("hex"),
    purpose: "history",
    accountId: owner.id,
    conversationId: conversation.id,
    origin: "https://workspace.example.invalid",
    voiceSessionId: null,
    ticketExpiresAt: new Date(Date.now() + 60000),
    expiresAt: new Date(Date.now() + 300000),
  }
  return { ...db, store, owner, other, conversation, ticket }
}

test("durable authority binds exact purpose, scope, origin and deadlines, and consumes once across stores", async (t) => {
  const f = await setup(t)
  await f.store.transport.issue(f.ticket)
  const otherConversation = await f.store.createConversation(f.owner.id)
  for (const patch of [
    { purpose: "audio" },
    { conversationId: otherConversation.id },
    { origin: "https://foreign.example.invalid" },
    { ticketExpiresAt: new Date(f.ticket.ticketExpiresAt.getTime() + 1) },
    { expiresAt: new Date(f.ticket.expiresAt.getTime() + 1) },
    { voiceSessionId: randomUUID() },
  ])
    assert.equal(
      await f.store.transport.consume({ ...f.ticket, ...patch }),
      undefined
    )
  await assert.rejects(
    f.store.transport.consume({ ...f.ticket, accountId: f.other.id }),
    ResourceNotFound
  )
  const attempts = await Promise.all(
    Array.from({ length: 12 }, () =>
      new ConversationStore(f.pool).transport.consume(f.ticket)
    )
  )
  const admitted = attempts.filter(Boolean)
  assert.equal(admitted.length, 1)
  const id = admitted[0]
  assert.equal(await f.store.transport.active(id, f.ticket), true)
  assert.equal(
    await f.store.transport.active(id, {
      ...f.ticket,
      origin: "https://foreign.example.invalid",
    }),
    false
  )
  await f.store.transport.release(id)
  await f.store.transport.release(id)
  assert.equal(
    await new ConversationStore(f.pool).transport.active(id, f.ticket),
    false
  )
  assert.equal(await f.store.transport.consume(f.ticket), undefined)
})

test("ticket expiry and pruning cannot reopen old authority; cleanup is bounded and preserves live tombstones", async (t) => {
  const f = await setup(t)
  await f.store.transport.issue(f.ticket)
  const id = await f.store.transport.consume(f.ticket)
  await f.store.transport.release(id)
  const fresh = {
    ...f.ticket,
    ticketHash: createHash("sha256").update(randomUUID()).digest("hex"),
  }
  await f.store.transport.issue(fresh)
  assert.equal(
    (await f.pool.query("SELECT count(*)::int n FROM transport_tickets"))
      .rows[0].n,
    2
  )
  assert.equal(await f.store.transport.consume(f.ticket), undefined)
  // Inject elapsed wall time into only synthetic rows, preserving constraints.
  await f.pool.query(
    "UPDATE transport_tickets SET created_at=clock_timestamp()-interval '10 minutes', ticket_expires_at=clock_timestamp()-interval '6 minutes', expires_at=clock_timestamp()-interval '5 minutes' WHERE ticket_hash=$1",
    [f.ticket.ticketHash]
  )
  assert.equal(await f.store.transport.active(id, f.ticket), false)
  for (let i = 0; i < 105; i++)
    await f.pool.query(
      "INSERT INTO transport_tickets(ticket_hash,purpose,account_id,conversation_id,origin,created_at,ticket_expires_at,expires_at) VALUES($1,'history',$2,$3,$4,clock_timestamp()-interval '10 minutes',clock_timestamp()-interval '6 minutes',clock_timestamp()-interval '5 minutes')",
      [
        createHash("sha256").update(randomUUID()).digest("hex"),
        f.owner.id,
        f.conversation.id,
        f.ticket.origin,
      ]
    )
  await f.store.transport.issue({
    ...fresh,
    ticketHash: createHash("sha256").update(randomUUID()).digest("hex"),
  })
  assert.equal(
    (
      await f.pool.query(
        "SELECT count(*)::int n FROM transport_tickets WHERE expires_at<clock_timestamp()"
      )
    ).rows[0].n,
    6
  )
  assert.equal(await f.store.transport.consume(f.ticket), undefined)
  assert.equal(await f.store.transport.active(id, f.ticket), false)
  assert.ok(await f.store.transport.consume(fresh))
})

test("an unconsumed PostgreSQL-expired ticket fails even when Redis could retain an older copy", async (t) => {
  const f = await setup(t)
  await f.store.transport.issue(f.ticket)
  const expired = new Date(Date.now() - 1000)
  await f.pool.query(
    "UPDATE transport_tickets SET ticket_expires_at=$1 WHERE ticket_hash=$2",
    [expired, f.ticket.ticketHash]
  )
  assert.equal(
    await f.store.transport.consume({ ...f.ticket, ticketExpiresAt: expired }),
    undefined
  )
  assert.equal(
    (await f.pool.query("SELECT consumed_at FROM transport_tickets")).rows[0]
      .consumed_at,
    null
  )
})

test("ownership loss invalidates the old ledger scope without rewriting its historical owner", async (t) => {
  const f = await setup(t)
  await f.store.transport.issue(f.ticket)
  const id = await f.store.transport.consume(f.ticket)
  await f.pool.query("UPDATE conversations SET account_id=$1 WHERE id=$2", [
    f.other.id,
    f.conversation.id,
  ])
  assert.equal(await f.store.transport.active(id, f.ticket), false)
  assert.equal(
    (
      await f.pool.query(
        "SELECT account_id FROM transport_tickets WHERE id=$1",
        [id]
      )
    ).rows[0].account_id,
    f.owner.id
  )
})
