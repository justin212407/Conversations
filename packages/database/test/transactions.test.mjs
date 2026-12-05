import assert from "node:assert/strict"
import { test } from "node:test"
import pg from "pg"
import { sql } from "drizzle-orm"
import {
  ConversationStore,
  migrateDatabase,
  checkDatabaseSchema,
} from "../dist/index.js"
import { createTestDatabase } from "./database-fixture.mjs"
import { ApplicationDatabase } from "../dist/database.js"

async function setup(t) {
  const database = await createTestDatabase()
  await migrateDatabase(database.pool)
  const leases = []
  const faults = []
  const statements = []
  const pool = new pg.Pool({
    connectionString: database.connectionString,
    max: 1,
    connectionTimeoutMillis: 150,
    query_timeout: 500,
  })
  pool.on("error", () => {})
  pool.on("connect", (client) => {
    const query = client.query.bind(client)
    client.query = (...args) => {
      const text = typeof args[0] === "string" ? args[0] : args[0].text
      statements.push(text)
      const fault = faults.find((item) => item.match.test(text))
      if (fault) {
        faults.splice(faults.indexOf(fault), 1)
        if (fault.before) return Promise.reject(fault.error)
        return query(...args).then(() => {
          throw fault.error
        })
      }
      return query(...args)
    }
  })
  pool.on("acquire", (client) => {
    const lease = { client, releases: [] }
    leases.push(lease)
  })
  pool.on("release", (discard, client) => {
    leases.findLast((lease) => lease.client === client).releases.push(discard)
  })
  t.after(async () => {
    // A red regression must still clean up its own leaked connection.
    for (const lease of leases)
      if (!lease.releases.length) lease.client.release(true)
    await pool.end()
    await database.close()
  })
  const store = new ConversationStore(pool)
  const account = await store.provisionAccount("user_transaction_ownership")
  return {
    database,
    pool,
    store,
    account,
    leases,
    faults,
    statements,
    db: new ApplicationDatabase(pool),
  }
}

async function available(f) {
  assert.equal((await f.pool.query("SELECT 1 AS ready")).rows[0].ready, 1)
  await checkDatabaseSchema(f.pool)
  const abandoned = await f.database.pool.query(
    "SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND state LIKE 'idle in transaction%'"
  )
  assert.deepEqual(abandoned.rows, [])
  assert.ok(f.leases.every((lease) => lease.releases.length === 1))
}

test("store discards a lost BEGIN acknowledgement and the next request acquires a client", async (t) => {
  const f = await setup(t)
  const failure = new Error("Lost BEGIN ack")
  f.faults.push({ match: /^begin\b/i, error: failure })
  await assert.rejects(
    f.store.createConversation(f.account.id, "Must roll back"),
    (error) => error === failure
  )
  assert.equal(f.leases.at(-1).releases[0], true)
  await available(f)
  assert.equal(
    (await f.pool.query("SELECT count(*)::int AS n FROM conversations")).rows[0]
      .n,
    0
  )
  const next = await f.store.createConversation(f.account.id, "Recovered")
  assert.equal(next.title, "Recovered")
  await available(f)
})

test("callback failure rolls back once, preserves even a non-Error value and reuses the healthy lease", async (t) => {
  const f = await setup(t)
  const failure = { reason: "callback" }
  let calls = 0
  const client = f.leases.at(-1).client
  await assert.rejects(
    f.db.transaction(async (tx) => {
      calls++
      await tx.execute(
        sql`UPDATE accounts SET clerk_subject='user_uncommitted' WHERE id=${f.account.id}`
      )
      throw failure
    }),
    (error) => error === failure
  )
  assert.equal(calls, 1)
  assert.equal(
    f.statements.filter((text) => /^rollback\b/i.test(text)).length,
    1
  )
  assert.equal(f.leases.at(-1).client, client)
  assert.ok(!f.leases.at(-1).releases[0])
  await available(f)
  assert.equal(
    (await f.pool.query("SELECT clerk_subject FROM accounts")).rows[0]
      .clerk_subject,
    "user_transaction_ownership"
  )
})

for (const before of [true, false]) {
  test(`rollback ${before ? "rejection" : "lost acknowledgement"} discards the lease without replacing the callback failure`, async (t) => {
    const f = await setup(t)
    const failure = undefined
    f.faults.push({
      match: /^rollback\b/i,
      before,
      error: new Error("Rollback unavailable"),
    })
    let caught = false
    try {
      await f.db.transaction(async (tx) => {
        await tx.execute(
          sql`UPDATE accounts SET clerk_subject='user_uncommitted' WHERE id=${f.account.id}`
        )
        throw failure
      })
    } catch (error) {
      caught = true
      assert.equal(error, failure)
    }
    assert.ok(caught)
    assert.ok(f.leases.at(-1).releases[0])
    await available(f)
    assert.equal(
      (await f.pool.query("SELECT clerk_subject FROM accounts")).rows[0]
        .clerk_subject,
      "user_transaction_ownership"
    )
  })
}

for (const before of [true, false]) {
  for (const cleanupFails of [true, false]) {
    test(`COMMIT ${before ? "rejected before delivery" : "acknowledgement lost"}, cleanup ${cleanupFails ? "fails" : "succeeds"}: failure remains primary and mutation runs once`, async (t) => {
      const f = await setup(t)
      const failure = new Error("Commit unavailable")
      f.faults.push({ match: /^commit\b/i, before, error: failure })
      // Cleanup failure must not replace the uncertain commit failure either.
      if (cleanupFails)
        f.faults.push({
          match: /^rollback\b/i,
          before: true,
          error: new Error("Cleanup unavailable"),
        })
      await assert.rejects(
        f.store.createConversation(f.account.id, "Once"),
        (error) => error === failure
      )
      assert.ok(f.leases.at(-1).releases[0])
      await available(f)
      const expected = before ? 0 : 1
      assert.equal(
        (await f.pool.query("SELECT count(*)::int AS n FROM conversations"))
          .rows[0].n,
        expected
      )
      assert.equal(
        (await f.pool.query("SELECT count(*)::int AS n FROM handoffs")).rows[0]
          .n,
        expected
      )
    })
  }
}

test("a COMMIT that PostgreSQL answers ROLLBACK cannot return callback success", async (t) => {
  const f = await setup(t)
  await assert.rejects(
    f.db.transaction(async (tx) => {
      await assert.rejects(tx.execute(sql`SELECT 1/0`))
      return "Not committed"
    })
  )
  await available(f)
})

test("nested work uses savepoints on one lease and rolls back only its own mutation", async (t) => {
  const f = await setup(t)
  const initial = f.leases.length
  const failure = { reason: "nested callback" }
  await f.db.transaction(async (tx) => {
    await tx.execute(
      sql`UPDATE accounts SET clerk_subject='user_outer' WHERE id=${f.account.id}`
    )
    await assert.rejects(
      tx.transaction(async (nested) => {
        await nested.execute(
          sql`UPDATE accounts SET clerk_subject='user_nested' WHERE id=${f.account.id}`
        )
        throw failure
      }),
      (error) => error === failure
    )
    await tx.transaction(async (nested) => {
      assert.equal(
        (await nested.execute(sql`SELECT clerk_subject FROM accounts`)).rows[0]
          .clerk_subject,
        "user_outer"
      )
    })
  })
  assert.equal(f.leases.length, initial + 1)
  assert.ok(!f.leases.at(-1).releases[0])
  await available(f)
  assert.equal(
    (await f.pool.query("SELECT clerk_subject FROM accounts")).rows[0]
      .clerk_subject,
    "user_outer"
  )
})

test("a swallowed savepoint-control failure still prevents outer success and discards its lease", async (t) => {
  const f = await setup(t)
  const failure = new Error("Savepoint ack lost")
  f.faults.push({ match: /^release savepoint\b/i, error: failure })
  await assert.rejects(
    f.db.transaction(async (tx) => {
      await assert.rejects(
        tx.transaction(async (nested) => {
          await nested.execute(
            sql`UPDATE accounts SET clerk_subject='user_nested' WHERE id=${f.account.id}`
          )
        }),
        (error) => error === failure
      )
    }),
    (error) => error === failure
  )
  assert.ok(f.leases.at(-1).releases[0])
  await available(f)
  assert.equal(
    (await f.pool.query("SELECT clerk_subject FROM accounts")).rows[0]
      .clerk_subject,
    "user_transaction_ownership"
  )
})

test("nested rollback failure retains its callback error and poisons the shared lease even if caught", async (t) => {
  const f = await setup(t)
  const failure = { reason: "nested callback" }
  const cleanup = new Error("Savepoint rollback unavailable")
  f.faults.push({
    match: /^rollback to savepoint\b/i,
    before: true,
    error: cleanup,
  })
  await assert.rejects(
    f.db.transaction(async (tx) => {
      await assert.rejects(
        tx.transaction(async (nested) => {
          await nested.execute(
            sql`UPDATE accounts SET clerk_subject='user_nested' WHERE id=${f.account.id}`
          )
          throw failure
        }),
        (error) => error === failure
      )
    }),
    (error) => error === failure
  )
  assert.ok(f.leases.at(-1).releases[0])
  await available(f)
  assert.equal(
    (await f.pool.query("SELECT clerk_subject FROM accounts")).rows[0]
      .clerk_subject,
    "user_transaction_ownership"
  )
})

test("transaction options and explicit rollback retain Drizzle behavior", async (t) => {
  const f = await setup(t)
  const client = f.leases.at(-1).client
  await f.db.transaction(
    async (tx) => {
      assert.equal(
        (await tx.execute(sql`SHOW transaction_isolation`)).rows[0]
          .transaction_isolation,
        "serializable"
      )
      assert.equal(
        (await tx.execute(sql`SHOW transaction_read_only`)).rows[0]
          .transaction_read_only,
        "on"
      )
    },
    {
      isolationLevel: "serializable",
      accessMode: "read only",
      deferrable: true,
    }
  )
  assert.equal(f.leases.at(-1).client, client)
  assert.equal(f.leases.at(-1).releases[0], false)
  await assert.rejects(
    f.db.transaction(async (tx) => tx.rollback()),
    /Rollback/
  )
  await available(f)
})

test("empty and undefined transaction options retain session defaults while explicit deferrable false overrides them", async (t) => {
  const f = await setup(t)
  await f.pool.query("SET default_transaction_deferrable = on")
  const cases = [
    {},
    { isolationLevel: undefined, accessMode: undefined, deferrable: undefined },
    { deferrable: false },
  ]
  const outcomes = []
  for (const config of cases) {
    const setting = await f.db
      .transaction(async (tx) => {
        return (await tx.execute(sql`SHOW transaction_deferrable`)).rows[0]
          .transaction_deferrable
      }, config)
      .catch((error) => ({ errorCode: error.cause?.code ?? error.code }))
    outcomes.push(setting)
  }
  await available(f)
  assert.deepEqual(outcomes, ["on", "on", "off"])
})

test("failed acquisition runs no callback and has no lease to release", async (t) => {
  const f = await setup(t)
  const held = await f.pool.connect()
  let calls = 0
  try {
    await assert.rejects(
      f.db.transaction(async () => {
        calls++
      }),
      /timeout/
    )
    assert.equal(calls, 0)
  } finally {
    held.release()
  }
  await available(f)
})
