import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import {
  ConversationStore,
  ConversationConflict,
  ResourceNotFound,
  InvalidInput,
  migrateDatabase,
  checkDatabaseSchema,
} from "../dist/index.js"
import { domainEventSchema } from "@conversations/shared"
import { createTestDatabase } from "./database-fixture.mjs"

async function setup(t) {
  const db = await createTestDatabase()
  t.after(() => db.close())
  await migrateDatabase(db.pool)
  await checkDatabaseSchema(db.pool)
  const store = new ConversationStore(db.pool)
  const owner = await store.provisionAccount("user_voice_owner")
  const other = await store.provisionAccount("user_voice_other")
  const conversation = await store.createConversation(owner.id)
  const args = [owner.id, conversation.id]
  const start = () => store.voice.start(...args, randomUUID())
  const countEvents = async () =>
    (
      await db.pool.query(
        "SELECT count(*)::int AS n FROM handoffs WHERE kind='event'"
      )
    ).rows[0].n
  return { ...db, store, owner, other, conversation, args, start, countEvents }
}
async function active(t) {
  const f = await setup(t)
  const { session } = await f.start()
  const { executionToken } = await f.store.voice.claim(
    ...f.args,
    session.sessionId
  )
  return {
    ...f,
    session,
    executionToken,
    owned: [...f.args, session.sessionId, executionToken],
  }
}
const proof = (content = "Ready", lastFrame = 3) => ({
  content,
  lastFrame,
  audioBytes: 4800,
  generationComplete: true,
  turnComplete: true,
  interrupted: false,
})
const identity = (a) => [a.activityId, a.receiptId]

test("owned voice input and transcription each verify the operation and clock in one read", async (t) => {
  const f = await active(t)
  const { activity } = await f.store.voice.registerActivity(
    ...f.owned,
    randomUUID()
  )
  const queries = []
  const restore = new Map()
  const record = (client) => {
    if (restore.has(client)) return
    const query = client.query
    restore.set(client, query)
    client.query = (...args) => {
      const statement = typeof args[0] === "string" ? args[0] : args[0]?.text
      if (statement) queries.push(statement.toLowerCase())
      return query.apply(client, args)
    }
  }
  f.pool.on("acquire", record)
  const ownershipReads = () =>
    queries.filter(
      (query) =>
        query.startsWith("select") &&
        (query.includes('from "operations"') ||
          query.includes("floor(extract(epoch from clock_timestamp())"))
    )
  try {
    const ended = await f.store.voice.endInput(
      ...f.owned,
      ...identity(activity)
    )
    assert.equal(ended.status, "processing")
    const endReads = ownershipReads().length
    queries.length = 0
    await f.store.voice.commitUser(...f.owned, ...identity(activity), "Ready.")
    assert.deepEqual(
      { endReads, commitReads: ownershipReads().length },
      { endReads: 1, commitReads: 1 }
    )
  } finally {
    f.pool.off("acquire", record)
    for (const [client, query] of restore) client.query = query
  }
})

test("voice admission and exclusive claim converge replay while fencing text/mutation and preserving global request identity", async (t) => {
  const f = await setup(t),
    request = randomUUID()
  const starts = await Promise.all(
    Array.from({ length: 12 }, () => f.store.voice.start(...f.args, request))
  )
  assert.equal(new Set(starts.map((x) => x.session.sessionId)).size, 1)
  assert.equal(starts.filter((x) => !x.replayed).length, 1)
  const session = starts[0].session
  assert.deepEqual(Object.keys(session).sort(), [
    "conversationId",
    "expiresAt",
    "failureCode",
    "joinExpiresAt",
    "operationId",
    "sessionId",
    "status",
  ])
  assert.equal(
    Date.parse(session.expiresAt) - Date.parse(session.joinExpiresAt),
    270000
  )
  const claims = await Promise.allSettled(
    Array.from({ length: 12 }, () =>
      f.store.voice.claim(...f.args, session.sessionId)
    )
  )
  assert.equal(claims.filter((x) => x.status === "fulfilled").length, 1)
  assert.ok(
    claims
      .filter((x) => x.status === "rejected")
      .every((x) => x.reason instanceof ConversationConflict)
  )
  assert.equal(
    (
      await f.pool.query(
        "SELECT count(*)::int AS n FROM handoffs WHERE kind='job'"
      )
    ).rows[0].n,
    0
  )
  assert.equal(
    (await f.store.commands.activeOperation(...f.args)).kind,
    "voice"
  )
  await assert.rejects(
    f.store.commands.submitText(...f.args, randomUUID(), "Blocked"),
    ConversationConflict
  )
  await assert.rejects(
    f.store.updateConversation(...f.args, { title: "Blocked" }),
    ConversationConflict
  )
  await assert.rejects(
    f.store.commands.persistFinalMessage(...f.args, {
      deliveryId: randomUUID(),
      role: "user",
      modality: "voice",
      content: "Bypass",
    }),
    ConversationConflict
  )
  await assert.rejects(
    f.store.voice.get(f.other.id, f.conversation.id, session.sessionId),
    ResourceNotFound
  )
  const otherConversation = await f.store.createConversation(f.owner.id)
  await assert.rejects(
    f.store.voice.start(f.owner.id, otherConversation.id, request),
    ConversationConflict
  )
  await assert.rejects(
    f.store.commands.submitText(
      f.owner.id,
      otherConversation.id,
      request,
      "Reused"
    ),
    ConversationConflict
  )
  assert.equal(
    (await f.store.voice.start(...f.args, request)).session.status,
    "active"
  )
})

test("cross-conversation text/voice request races commit exactly one account-wide command", async (t) => {
  const f = await setup(t),
    c2 = await f.store.createConversation(f.owner.id),
    request = randomUUID()
  const results = await Promise.allSettled([
    f.store.voice.start(...f.args, request),
    f.store.commands.submitText(
      f.owner.id,
      c2.id,
      request,
      "Same request namespace"
    ),
  ])
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1)
  assert.ok(
    results.find((x) => x.status === "rejected").reason instanceof
      ConversationConflict
  )
  assert.equal(
    (
      await f.pool.query(
        "SELECT count(*)::int AS n FROM operations WHERE client_request_id=$1",
        [request]
      )
    ).rows[0].n,
    1
  )
})

test("normal completion requires sealed provider output, exact nonpremature playback ack and authoritative user; duplicates append nothing", async (t) => {
  const f = await active(t),
    r = randomUUID()
  const admitted = await Promise.all(
    Array.from({ length: 8 }, () =>
      f.store.voice.registerActivity(...f.owned, r)
    )
  )
  assert.equal(admitted.filter((x) => !x.replayed).length, 1)
  const a = admitted[0].activity,
    scope = [...f.owned, ...identity(a)]
  assert.deepEqual(admitted[0].context, [])
  await assert.rejects(
    f.store.voice.acknowledgePlayback(...scope, 3),
    ConversationConflict
  )
  await assert.rejects(
    f.store.voice.commitUser(...scope, "Earlier than input end"),
    ConversationConflict
  )
  await f.store.voice.endInput(...scope)
  await assert.rejects(
    f.store.voice.sealResponse(...scope, {
      ...proof(),
      generationComplete: false,
    }),
    InvalidInput
  )
  await assert.rejects(
    f.store.voice.sealResponse(...scope, { ...proof(), audioBytes: 0 }),
    InvalidInput
  )
  await assert.rejects(
    f.store.voice.sealResponse(...scope, { ...proof(), extra: true }),
    InvalidInput
  )
  await f.store.voice.sealResponse(...scope, proof())
  await assert.rejects(
    f.store.voice.acknowledgePlayback(...scope, 4),
    ConversationConflict
  )
  await f.store.voice.acknowledgePlayback(...scope, 3)
  assert.deepEqual(
    (await f.store.listMessages(...f.args)).map((m) => m.state),
    ["pending", "pending"]
  )
  assert.equal(
    (await f.store.voice.commitUser(...scope, "Please say ready")).status,
    "completed"
  )
  const before = await f.countEvents()
  await f.store.voice.commitUser(...scope, "Please say ready")
  await f.store.voice.sealResponse(...scope, {
    interrupted: false,
    turnComplete: true,
    generationComplete: true,
    audioBytes: 4800,
    lastFrame: 3,
    content: "Ready",
  })
  await f.store.voice.acknowledgePlayback(...scope, 3)
  assert.equal(await f.countEvents(), before)
  await assert.rejects(
    f.store.voice.commitUser(...scope, "Changed text"),
    ConversationConflict
  )
  await assert.rejects(
    f.store.voice.sealResponse(...scope, proof("Different")),
    ConversationConflict
  )
  assert.deepEqual(
    (await f.store.listMessages(...f.args)).map((m) => [
      m.role,
      m.state,
      m.content,
    ]),
    [
      ["user", "completed", "Please say ready"],
      ["assistant", "completed", "Ready"],
    ]
  )
  const replay = await f.store.voice.registerActivity(...f.owned, r)
  assert.equal(replay.replayed, true)
  assert.deepEqual(replay.context, []) // ASR saved after registration cannot leak into seed on replay.
  assert.equal(replay.activity.activityId, a.activityId)
  const events = (
    await f.pool.query(
      "SELECT payload FROM handoffs WHERE kind='event' ORDER BY sequence"
    )
  ).rows.map((r) => domainEventSchema.parse(r.payload))
  assert.ok(events.every((e, i) => e.sequence === i + 1))
  assert.equal(events.filter((e) => e.type === "message.completed").length, 2)
  assert.ok(
    events
      .filter((e) => e.type === "message.completed")
      .every((e) => e.payload.message.operationId === null)
  )
  const next = await f.store.voice.registerActivity(...f.owned, randomUUID())
  assert.deepEqual(
    next.context.map((m) => [m.role, m.content]),
    [
      ["user", "Please say ready"],
      ["assistant", "Ready"],
    ]
  )
  await assert.rejects(
    f.store.updateMessage(...f.args, a.assistantMessageId, {
      state: "failed",
      content: "Bypass",
    }),
    ConversationConflict
  )
})

test("barge-in fences delayed callbacks and preserves committed user with equal utterance identities and ordered outbox", async (t) => {
  const f = await active(t)
  const first = (await f.store.voice.registerActivity(...f.owned, randomUUID()))
      .activity,
    s1 = [...f.owned, ...identity(first)]
  await f.store.voice.endInput(...s1)
  await f.store.voice.commitUser(...s1, "Repeat this")
  await f.store.voice.sealResponse(...s1, proof("Unheard remainder"))
  const second = await f.store.voice.registerActivity(...f.owned, randomUUID()),
    s2 = [...f.owned, ...identity(second.activity)]
  assert.deepEqual(
    second.context.map((m) => m.content),
    ["Repeat this"]
  )
  assert.equal(second.activity.ordinal, 2)
  assert.notEqual(second.activity.receiptId, first.receiptId)
  assert.notEqual(second.activity.userMessageId, first.userMessageId)
  await assert.rejects(
    f.store.voice.acknowledgePlayback(...s1, 3),
    ConversationConflict
  )
  await assert.rejects(
    f.store.voice.commitUser(...s1, "Late"),
    ConversationConflict
  )
  await f.store.voice.endInput(...s2)
  await f.store.voice.commitUser(...s2, "Repeat this")
  await f.store.voice.failActivity(...s2, "provider_error")
  const history = await f.store.history.messages(...f.args)
  assert.deepEqual(
    history.items.map((m) => [m.role, m.state]),
    [
      ["user", "completed"],
      ["assistant", "interrupted"],
      ["user", "completed"],
      ["assistant", "failed"],
    ]
  )
  assert.deepEqual(
    history.items.filter((m) => m.state === "completed").map((m) => m.content),
    ["Repeat this", "Repeat this"]
  )
  assert.equal(history.items[3].operationId, null) // Never discover a text-worker retry for voice.
  assert.equal(history.items[3].failureCode, "provider_error")
  assert.equal(history.items[0].failureCode, null)
  assert.equal(history.items[2].failureCode, null)
  const third = await f.store.voice.registerActivity(...f.owned, randomUUID())
  assert.deepEqual(
    third.context.map((m) => m.content),
    ["Repeat this", "Repeat this"]
  )
})

test("receipt and ownership mismatches cannot mutate and ending retains the operation until its owner joins cleanup", async (t) => {
  const f = await active(t),
    a = (await f.store.voice.registerActivity(...f.owned, randomUUID()))
      .activity
  const scope = [...f.owned, ...identity(a)]
  await assert.rejects(
    f.store.voice.endInput(
      ...f.args,
      f.session.sessionId,
      randomUUID(),
      ...identity(a)
    ),
    ConversationConflict
  )
  await assert.rejects(
    f.store.voice.endInput(...f.owned, a.activityId, randomUUID()),
    ResourceNotFound
  )
  await assert.rejects(
    f.store.voice.endInput(
      f.other.id,
      f.conversation.id,
      f.session.sessionId,
      f.executionToken,
      ...identity(a)
    ),
    ResourceNotFound
  )
  assert.equal(
    (await f.store.voice.requestEnd(...f.args, f.session.sessionId)).status,
    "ending"
  )
  assert.equal((await f.store.voice.checkOwner(...f.owned)).status, "ending")
  await assert.rejects(f.store.voice.endInput(...scope), ConversationConflict)
  await assert.rejects(
    f.store.commands.submitText(...f.args, randomUUID(), "Still held"),
    ConversationConflict
  )
  await assert.rejects(
    f.store.voice.settle(...f.args, f.session.sessionId, randomUUID(), {
      status: "ended",
    }),
    ConversationConflict
  )
  assert.equal(
    (await f.store.voice.settle(...f.owned, { status: "ended" })).status,
    "ended"
  )
  const before = await f.countEvents()
  await f.store.voice.settle(...f.owned, { status: "ended" })
  await f.store.voice.requestEnd(...f.args, f.session.sessionId)
  assert.equal(await f.countEvents(), before)
  assert.deepEqual(
    (await f.store.listMessages(...f.args)).map((m) => m.state),
    ["interrupted", "interrupted"]
  )
  await f.store.commands.submitText(...f.args, randomUUID(), "Text works again")
  await assert.rejects(
    f.store.voice.claim(...f.args, f.session.sessionId),
    ConversationConflict
  )
})

test("expiry and restart recover bounded abandoned sessions without rewriting completed history or accepting stale owner writes", async (t) => {
  const f = await active(t),
    a = (await f.store.voice.registerActivity(...f.owned, randomUUID()))
      .activity,
    scope = [...f.owned, ...identity(a)]
  await f.store.voice.endInput(...scope)
  await f.store.voice.commitUser(...scope, "Keep this completed user")
  await f.pool.query(
    "UPDATE voice_sessions SET created_at=clock_timestamp()-interval '6 minutes',join_expires_at=clock_timestamp()-interval '5 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1",
    [f.session.sessionId]
  )
  await assert.rejects(
    f.store.voice.sealResponse(...scope, proof()),
    ConversationConflict
  )
  const restarted = new ConversationStore(f.pool)
  assert.equal(await restarted.voice.recoverExpired(1), 1)
  assert.equal(await restarted.voice.recoverExpired(1), 0)
  assert.equal(
    (await restarted.voice.get(...f.args, f.session.sessionId)).status,
    "interrupted"
  )
  assert.deepEqual(
    (await restarted.listMessages(...f.args)).map((m) => [m.state, m.content]),
    [
      ["completed", "Keep this completed user"],
      ["interrupted", ""],
    ]
  )
  const next = (await restarted.voice.start(...f.args, randomUUID())).session
  assert.notEqual(next.sessionId, f.session.sessionId)
  await assert.rejects(
    restarted.voice.commitUser(...scope, "Keep this completed user"),
    ConversationConflict
  )
  const other = await restarted.createConversation(f.owner.id)
  const abandoned = (
    await restarted.voice.start(f.owner.id, other.id, randomUUID())
  ).session
  await f.pool.query(
    "UPDATE voice_sessions SET created_at=clock_timestamp()-interval '1 minute',join_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
    [abandoned.sessionId]
  )
  assert.equal(await restarted.voice.recoverExpired(1), 1)
  await assert.rejects(
    restarted.voice.claim(f.owner.id, other.id, abandoned.sessionId),
    ConversationConflict
  )
  await assert.rejects(restarted.voice.recoverExpired(101), InvalidInput)
})

test("unclaimed stop can settle safely and database constraints enforce session operation ownership and activity associations", async (t) => {
  const f = await setup(t),
    s = (await f.start()).session
  assert.equal(
    (await f.store.voice.requestEnd(...f.args, s.sessionId)).status,
    "ended"
  )
  await assert.rejects(
    f.store.voice.claim(...f.args, s.sessionId),
    ConversationConflict
  )
  const c2 = await f.store.createConversation(f.owner.id)
  const accepted = await f.store.commands.submitText(
    f.owner.id,
    c2.id,
    randomUUID(),
    "Text"
  )
  await assert.rejects(
    f.pool.query(
      "INSERT INTO voice_sessions(id,account_id,conversation_id,join_expires_at,expires_at) VALUES($1,$2,$3,clock_timestamp()+interval '30 seconds',clock_timestamp()+interval '5 minutes')",
      [accepted.operationId, f.owner.id, c2.id]
    ),
    (e) => e.code === "23503"
  )
  const session = (await f.store.voice.start(...f.args, randomUUID())).session
  const claimed = await f.store.voice.claim(...f.args, session.sessionId)
  const owned = [...f.args, session.sessionId, claimed.executionToken]
  const a = (await f.store.voice.registerActivity(...owned, randomUUID()))
    .activity
  await assert.rejects(
    f.pool.query(
      "UPDATE voice_activities SET acknowledged_frame=5 WHERE id=$1",
      [a.activityId]
    ),
    (e) => e.code === "23514"
  )
  await assert.rejects(
    f.pool.query("UPDATE voice_activities SET user_message_id=$2 WHERE id=$1", [
      a.activityId,
      accepted.userMessageId,
    ]),
    (e) => e.code === "23503"
  )
})

test("voice transactional outbox failures roll back predecessor interruption, new identities and ASR completion together", async (t) => {
  const f = await active(t)
  const a = (await f.store.voice.registerActivity(...f.owned, randomUUID()))
      .activity,
    scope = [...f.owned, ...identity(a)]
  await f.store.voice.endInput(...scope)
  await f.store.voice.commitUser(...scope, "Saved input")
  const before = await f.countEvents(),
    request = randomUUID()
  await f.pool.query(
    "ALTER TABLE handoffs ADD CONSTRAINT reject_created CHECK(type <> 'message.created') NOT VALID"
  )
  await assert.rejects(f.store.voice.registerActivity(...f.owned, request))
  assert.equal(await f.countEvents(), before)
  assert.deepEqual(
    (await f.store.listMessages(...f.args)).map((m) => m.state),
    ["completed", "pending"]
  )
  assert.equal(
    (
      await f.pool.query(
        "SELECT next_activity_ordinal FROM voice_sessions WHERE id=$1",
        [f.session.sessionId]
      )
    ).rows[0].next_activity_ordinal,
    1
  )
  await f.pool.query("ALTER TABLE handoffs DROP CONSTRAINT reject_created")
  const b = (await f.store.voice.registerActivity(...f.owned, request))
      .activity,
    s2 = [...f.owned, ...identity(b)]
  assert.equal(b.ordinal, 2)
  await f.store.voice.endInput(...s2)
  const prior = await f.countEvents()
  await f.pool.query(
    "ALTER TABLE handoffs ADD CONSTRAINT reject_completed CHECK(type <> 'message.completed') NOT VALID"
  )
  await assert.rejects(f.store.voice.commitUser(...s2, "Rollback this"))
  assert.equal(await f.countEvents(), prior)
  assert.equal(
    (await f.store.getMessage(...f.args, b.userMessageId)).state,
    "pending"
  )
  assert.equal(
    (
      await f.pool.query("SELECT user_hash FROM voice_activities WHERE id=$1", [
        b.activityId,
      ])
    ).rows[0].user_hash,
    null
  )
  await f.pool.query("ALTER TABLE handoffs DROP CONSTRAINT reject_completed")
  await f.store.voice.commitUser(...s2, "Rollback this")
  assert.equal(
    (await f.store.getMessage(...f.args, b.userMessageId)).content,
    "Rollback this"
  )
})

test("full-context bounds fail explicitly and legacy history cannot change during a voice epoch", async (t) => {
  const f = await setup(t)
  const [legacy] = await f.store.appendMessages(...f.args, [
    {
      role: "user",
      modality: "text",
      content: "Prior context",
      state: "completed",
    },
  ])
  const session = (await f.start()).session,
    claim = await f.store.voice.claim(...f.args, session.sessionId)
  const owned = [...f.args, session.sessionId, claim.executionToken],
    request = randomUUID()
  const a = await f.store.voice.registerActivity(...owned, request)
  await assert.rejects(
    f.store.updateMessage(...f.args, legacy.id, {
      state: "completed",
      content: "Changed seed",
    }),
    ConversationConflict
  )
  await f.store.voice.endInput(...owned, ...identity(a.activity))
  await f.store.voice.commitUser(...owned, ...identity(a.activity), "New user")
  assert.deepEqual(
    (await f.store.voice.registerActivity(...owned, request)).context,
    a.context
  )
  const over = await f.store.createConversation(f.owner.id)
  await f.store.appendMessages(
    f.owner.id,
    over.id,
    Array.from({ length: 100 }, () => ({
      role: "user",
      modality: "voice",
      content: "x",
      state: "completed",
    }))
  )
  const s = (await f.store.voice.start(f.owner.id, over.id, randomUUID()))
      .session,
    c = await f.store.voice.claim(f.owner.id, over.id, s.sessionId)
  const os = [f.owner.id, over.id, s.sessionId, c.executionToken],
    b = (await f.store.voice.registerActivity(...os, randomUUID())).activity
  await f.store.voice.endInput(...os, ...identity(b))
  await assert.rejects(
    f.store.voice.commitUser(...os, ...identity(b), "101st"),
    (e) => e.statusCode === 413
  )
  assert.equal(
    (await f.store.getMessage(f.owner.id, over.id, b.userMessageId)).state,
    "pending"
  )
})

test("late owner cleanup recovers expiry rather than reporting normal completion", async (t) => {
  const f = await active(t)
  await f.pool.query(
    "UPDATE voice_sessions SET created_at=clock_timestamp()-interval '6 minutes',join_expires_at=clock_timestamp()-interval '5 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1",
    [f.session.sessionId]
  )
  const ended = await f.store.voice.settle(...f.owned, { status: "ended" })
  assert.equal(ended.status, "interrupted")
  assert.equal(ended.failureCode, "expired")
  assert.equal(
    (
      await f.pool.query(
        "SELECT status,failure_code FROM operations WHERE id=$1",
        [f.session.sessionId]
      )
    ).rows[0].status,
    "interrupted"
  )
})
