import assert from "node:assert/strict"
import { test } from "node:test"
import { deferred } from "../../api/test/fixtures/voice-fixture.mjs"
import { voiceWorkspaceFixture } from "./fixtures/voice-workspace.mjs"

async function speak(page) {
  await page.evaluate(() => globalThis.syntheticVoice.speak(0.2))
  await page.waitForFunction(
    () => globalThis.serviceFixture.store.snapshot().voice.phase === "listening"
  )
  await page.waitForTimeout(500)
  await page.evaluate(() => globalThis.syntheticVoice.speak(0))
}

test(
  "the browser Stop button preserves playback already acknowledged during cleanup",
  { timeout: 45000 },
  async (t) => {
    const { api, conversation, page } = await voiceWorkspaceFixture(t)
    const playback = deferred()
    const shutdown = deferred()
    const release = deferred()
    const acknowledge = api.store.voice.acknowledgePlayback.bind(
      api.store.voice
    )
    const requestEnd = api.store.voice.requestEnd.bind(api.store.voice)
    api.store.voice.acknowledgePlayback = async (...args) => {
      playback.resolve()
      await release.promise
      return acknowledge(...args)
    }
    api.store.voice.requestEnd = async (...args) => {
      const session = await requestEnd(...args)
      shutdown.resolve()
      return session
    }
    try {
      await page
        .getByRole("button", { name: "Start voice", exact: true })
        .click()
      await page
        .getByText("Listening — speak naturally", { exact: true })
        .waitFor()
      await speak(page)
      await playback.promise
      await page
        .getByRole("button", { name: "Stop voice", exact: true })
        .click()
      await shutdown.promise
    } finally {
      release.resolve()
    }
    await page
      .getByRole("button", { name: "Start voice", exact: true })
      .waitFor()
    const { rows: activities } = await api.pool.query(
      "SELECT status, final_frame, acknowledged_frame FROM voice_activities WHERE conversation_id = $1",
      [conversation.id]
    )
    assert.deepEqual(activities, [
      { status: "completed", final_frame: 3, acknowledged_frame: 3 },
    ])
    await page.reload()
    await page
      .getByText("Your completed context stays in this conversation.", {
        exact: true,
      })
      .waitFor()
    const { items } = (
      await api.request("GET", `/v1/conversations/${conversation.id}/messages`)
    ).json()
    assert.deepEqual(
      items.map(({ role, state }) => ({ role, state })),
      [
        { role: "user", state: "completed" },
        { role: "assistant", state: "completed" },
      ]
    )
  }
)

test("rendered repeated voice/text turns survive reload/reopen and seed an explicit new session with exact completed PostgreSQL context", async (t) => {
  const f = await voiceWorkspaceFixture(t),
    { page } = f
  assert.equal(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).requests,
    0
  )
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Keep my text draft")
  await page.getByRole("button", { name: "Start voice", exact: true }).click()
  await page.getByText("Listening — speak naturally", { exact: true }).waitFor()
  assert.equal(
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .isEnabled(),
    false
  )
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Text after voice")
  for (let i = 1; i <= 2; i++) {
    await speak(page)
    await page.waitForFunction(
      (n) =>
        globalThis.serviceFixture.store
          .snapshot()
          .conversation.messages.filter(
            (m) => m.modality === "voice" && m.state === "completed"
          ).length === n,
      i * 2
    )
  }
  const history = (
    await f.api.request(
      "GET",
      `/v1/conversations/${f.conversation.id}/messages`
    )
  ).json().items
  assert.equal(history.length, 4)
  assert.equal(new Set(history.map((m) => m.id)).size, 4)
  assert.deepEqual(
    history.filter((m) => m.role === "user").map((m) => m.content),
    ["Repeat this.", "Repeat this."]
  )
  assert.equal(f.provider.responses.length, 2)
  assert.equal(f.provider.transcriptions.length, 2)
  assert.deepEqual(
    f.provider.responses[1].opts.context.map((m) => m.role),
    ["user", "assistant"]
  )
  await page.getByRole("button", { name: "Stop voice", exact: true }).click()
  await page.waitForFunction(
    () =>
      !globalThis.serviceFixture.store.snapshot().conversation.activeOperation
  )
  assert.ok(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).tracks.every(
      (s) => s === "ended"
    )
  )
  assert.equal(
    await page
      .getByRole("textbox", { name: "Message", exact: true })
      .inputValue(),
    "Text after voice"
  )
  await page.getByRole("button", { name: "Send message", exact: true }).click()
  await page
    .getByText("Text remains available after voice.", { exact: true })
    .waitFor()
  await page.waitForFunction(
    () =>
      globalThis.serviceFixture.store
        .snapshot()
        .conversation.messages.filter((m) => m.state === "completed").length ===
      6
  )
  const persisted = (
      await f.api.request(
        "GET",
        `/v1/conversations/${f.conversation.id}/messages`
      )
    ).json().items,
    document = await page.evaluate(() => globalThis.serviceFixture.documentId)
  assert.deepEqual(persisted.slice(0, 4), history)
  await page.reload()
  await page.waitForFunction(
    (prior) =>
      globalThis.serviceFixture?.documentId !== prior &&
      globalThis.serviceFixture?.store.snapshot().phase === "live",
    document
  )
  await page.getByRole("link", { name: "Conversations", exact: true }).click()
  await page.waitForFunction(
    () => globalThis.serviceFixture.store.snapshot().selectedId === null
  )
  await page
    .getByRole("link", { name: "Voice architecture notebook", exact: true })
    .click()
  await page.waitForFunction(
    (id) =>
      globalThis.serviceFixture.store.snapshot().selectedId === id &&
      globalThis.serviceFixture.store.snapshot().phase === "live",
    f.conversation.id
  )
  assert.deepEqual(
    await page.evaluate(
      () => globalThis.serviceFixture.store.snapshot().conversation.messages
    ),
    persisted
  )
  assert.equal(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).requests,
    0
  )
  assert.equal(f.provider.responses.length, 2)
  await page.getByRole("button", { name: "Start voice", exact: true }).click()
  await page.getByText("Listening — speak naturally", { exact: true }).waitFor()
  await speak(page)
  await page.waitForFunction(
    () =>
      globalThis.serviceFixture.store
        .snapshot()
        .conversation.messages.filter((m) => m.state === "completed").length ===
      8
  )
  assert.equal(f.provider.responses.length, 3)
  assert.equal(f.provider.transcriptions.length, 3)
  assert.deepEqual(
    f.provider.responses[2].opts.context.map((m) => [m.role, m.content]),
    persisted.map((m) => [m.role, m.content])
  )
  const resumed = (
    await f.api.request(
      "GET",
      `/v1/conversations/${f.conversation.id}/messages`
    )
  ).json().items
  assert.deepEqual(resumed.slice(0, 6), persisted)
  assert.equal(new Set(resumed.map((m) => m.id)).size, 8)
  assert.deepEqual(
    resumed.map((m) => m.sequence),
    [1, 2, 3, 4, 5, 6, 7, 8]
  )
  const events = (
    await f.api.pool.query(
      "SELECT payload FROM handoffs WHERE kind='event' AND conversation_id=$1 ORDER BY sequence",
      [f.conversation.id]
    )
  ).rows.map((r) => r.payload)
  assert.deepEqual(
    events
      .filter((e) => e.type === "message.completed")
      .map((e) => e.payload.message.id),
    resumed.map((m) => m.id)
  )
  assert.ok(
    events.every((e, i) => !i || e.sequence === events[i - 1].sequence + 1)
  )
  const sessions = await f.api.pool.query(
    "SELECT count(*)::int n FROM voice_sessions WHERE conversation_id=$1",
    [f.conversation.id]
  )
  assert.equal(sessions.rows[0].n, 2)
  await page.getByRole("button", { name: "Stop voice", exact: true }).click()
  await page.waitForFunction(
    () =>
      !globalThis.serviceFixture.store.snapshot().conversation.activeOperation
  )
})

test("rendered ASR/provider failure settles actual admission and leaves honest history and ordinary text usable", async (t) => {
  const f = await voiceWorkspaceFixture(t),
    { page } = f
  f.mode.asrFailure = "provider_error"
  await page.getByRole("button", { name: "Start voice", exact: true }).click()
  await page.getByText("Listening — speak naturally", { exact: true }).waitFor()
  await speak(page)
  await page
    .getByText(
      "Voice was interrupted or its free quota is unavailable. Check the session, then try again later.",
      { exact: true }
    )
    .waitFor()
  await page.waitForFunction(() => {
    const state = globalThis.serviceFixture.store.snapshot()
    return (
      !state.conversation.activeOperation &&
      !state.voice.cleanupPending &&
      state.conversation.messages.length === 2 &&
      state.conversation.messages.every((m) => m.state === "failed")
    )
  })
  assert.equal(f.provider.responses.length, 1)
  assert.equal(f.provider.transcriptions.length, 1)
  assert.ok(f.provider.responses[0].closeCalls > 0)
  assert.ok(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).tracks.every(
      (s) => s === "ended"
    )
  )
  const failed = (
    await f.api.request(
      "GET",
      `/v1/conversations/${f.conversation.id}/messages`
    )
  ).json().items
  assert.ok(
    failed.every(
      (m) => m.state === "failed" && m.failureCode === "provider_error"
    )
  )
  await page.reload()
  await page.waitForFunction(
    () => globalThis.serviceFixture?.store.snapshot().phase === "live"
  )
  assert.deepEqual(
    await page.evaluate(
      () => globalThis.serviceFixture.store.snapshot().conversation.messages
    ),
    failed
  )
  assert.equal(
    await page
      .getByRole("button", { name: "Retry response", exact: true })
      .count(),
    0
  )
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Text after the failed voice activity")
  await page.getByRole("button", { name: "Send message", exact: true }).click()
  await page
    .getByText("Text remains available after voice.", { exact: true })
    .waitFor()
  await page.waitForFunction(
    () =>
      globalThis.serviceFixture.store
        .snapshot()
        .conversation.messages.filter(
          (m) => m.modality === "text" && m.state === "completed"
        ).length === 2
  )
  const history = (
    await f.api.request(
      "GET",
      `/v1/conversations/${f.conversation.id}/messages`
    )
  ).json().items
  assert.deepEqual(history.slice(0, 2), failed)
  assert.equal(new Set(history.map((m) => m.id)).size, 4)
  assert.equal(f.provider.responses.length, 1)
  assert.equal(f.provider.transcriptions.length, 1)
  assert.equal(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).requests,
    0
  )
})

test("actual rendered denial, interruption, reload and account selection never restart or replay microphone", async (t) => {
  const f = await voiceWorkspaceFixture(t),
    { page } = f
  await page.evaluate(() => globalThis.syntheticVoice.deny(true))
  await page.getByRole("button", { name: "Start voice", exact: true }).click()
  await page
    .getByText(
      "Microphone access or audio setup was unavailable. Text remains available.",
      { exact: true }
    )
    .waitFor()
  assert.equal(f.provider.responses.length, 0)
  assert.equal(
    (await f.api.pool.query("SELECT count(*)::int n FROM voice_sessions"))
      .rows[0].n,
    0
  )
  await page.evaluate(() => globalThis.syntheticVoice.deny(false))
  f.mode.responseFrames = 20
  await page.getByRole("button", { name: "Start voice", exact: true }).click()
  await page.getByText("Listening — speak naturally", { exact: true }).waitFor()
  await speak(page)
  await page
    .getByText("Assistant speaking — you can interrupt", { exact: true })
    .waitFor()
  await page.evaluate(() => globalThis.syntheticVoice.speak(0.2))
  await page.waitForFunction(
    () => globalThis.serviceFixture.store.snapshot().voice.phase === "listening"
  )
  await page.waitForTimeout(250)
  await page.evaluate(() => globalThis.syntheticVoice.speak(0))
  await page.waitForFunction(() =>
    globalThis.serviceFixture.store
      .snapshot()
      .conversation.messages.some(
        (m) => m.role === "assistant" && m.state === "interrupted"
      )
  )
  await page.reload()
  await page.waitForFunction(
    () => globalThis.serviceFixture?.store.snapshot().phase === "live"
  )
  assert.equal(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).requests,
    0
  )
  await page.waitForFunction(
    () =>
      globalThis.serviceFixture.store.snapshot().voice.sessionId !== null ||
      !globalThis.serviceFixture.store.snapshot().conversation.activeOperation
  )
  if (
    await page.getByRole("button", { name: "Stop voice", exact: true }).count()
  ) {
    await page.getByRole("button", { name: "Stop voice", exact: true }).click()
    await page.waitForFunction(
      () =>
        !globalThis.serviceFixture.store.snapshot().conversation.activeOperation
    )
  }
  // Selection and identity changes stop an actively recording owner, not merely
  // an already stopped session. A token-callback refresh preserves that owner.
  await page.getByRole("button", { name: "Start voice", exact: true }).click()
  await page.getByText("Listening — speak naturally", { exact: true }).waitFor()
  const next = await f.api.create("Selection cleanup notebook")
  await page.evaluate(() => globalThis.serviceFixture.store.refreshList())
  await page
    .getByRole("link", { name: "Selection cleanup notebook", exact: true })
    .click()
  await page.waitForFunction(
    (id) =>
      globalThis.serviceFixture.store.snapshot().selectedId === id &&
      globalThis.serviceFixture.store.snapshot().phase === "live",
    next.id
  )
  assert.ok(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).tracks.every(
      (s) => s === "ended"
    )
  )
  assert.equal(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).requests,
    1
  )
  await page.getByRole("button", { name: "Start voice", exact: true }).click()
  await page.getByText("Listening — speak naturally", { exact: true }).waitFor()
  await page.evaluate(() => globalThis.serviceFixture.refresh())
  await page.waitForTimeout(50)
  assert.equal(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).requests,
    2
  )
  assert.equal(
    await page
      .getByText("Listening — speak naturally", { exact: true })
      .count(),
    1
  )
  await page.evaluate(() => globalThis.serviceFixture.identity("bob"))
  await page.waitForFunction(
    () => globalThis.serviceFixture.store.snapshot().account === "ready"
  )
  await page
    .getByRole("heading", { name: "Conversation unavailable", exact: true })
    .waitFor()
  assert.equal(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).requests,
    2
  )
  assert.ok(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).tracks.every(
      (s) => s === "ended"
    )
  )
})

test("pagehide during pending permission closes a late real stream and creates no voice admission", async (t) => {
  const f = await voiceWorkspaceFixture(t),
    { page } = f
  await page.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices
    )
    const Native = globalThis.AudioContext
    globalThis.captureContextAllocations = 0
    globalThis.AudioContext = class extends Native {
      constructor(options) {
        super(options)
        if (options?.sampleRate === 16000)
          globalThis.captureContextAllocations++
      }
    }
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: (...args) =>
        new Promise((resolve, reject) => {
          globalThis.grantPendingPermission = () =>
            original(...args).then(resolve, reject)
        }),
    })
  })
  await page.getByRole("button", { name: "Start voice", exact: true }).click()
  await page.waitForFunction(
    () => typeof globalThis.grantPendingPermission === "function"
  )
  await page.evaluate(() => globalThis.dispatchEvent(new Event("pagehide")))
  await page.evaluate(() => globalThis.grantPendingPermission())
  await page.waitForFunction(
    () =>
      !globalThis.serviceFixture.store.snapshot().voice.permissionPending &&
      !globalThis.serviceFixture.store.snapshot().voice.cleanupPending
  )
  assert.equal(
    await page.evaluate(() => globalThis.captureContextAllocations),
    0
  )
  assert.equal(f.provider.responses.length, 0)
  assert.equal(
    (await f.api.pool.query("SELECT count(*)::int n FROM voice_sessions"))
      .rows[0].n,
    0
  )
  assert.ok(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).tracks.every(
      (s) => s === "ended"
    )
  )
})

test("unmounting the production screen stops voice while its session provider stays mounted", async (t) => {
  const f = await voiceWorkspaceFixture(t),
    { page } = f
  await page.getByRole("button", { name: "Start voice", exact: true }).click()
  await page.getByText("Listening — speak naturally", { exact: true }).waitFor()
  const session = await page.evaluate(() => {
    const store = globalThis.serviceFixture.store
    globalThis.retainedWorkspaceStore = store
    return store.snapshot().voice.sessionId
  })
  assert.ok(session)
  // An unrelated rerender preserves the active owner. Only removing the screen
  // should stop capture, even though the account/session provider is retained.
  await page.evaluate(() => globalThis.serviceFixture.refresh())
  await page.getByText("Listening — speak naturally", { exact: true }).waitFor()
  await page.evaluate(() => globalThis.serviceFixture.showWorkspace(false))
  await page.waitForFunction(
    () =>
      !globalThis.serviceFixture.store.snapshot().conversation
        .activeOperation &&
      !globalThis.serviceFixture.store.snapshot().voice.cleanupPending
  )
  assert.ok(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).tracks.every(
      (s) => s === "ended"
    )
  )
  await page.evaluate(() => globalThis.serviceFixture.showWorkspace(true))
  await page.getByRole("button", { name: "Start voice", exact: true }).waitFor()
  assert.equal(
    await page.evaluate(
      () =>
        globalThis.serviceFixture.store === globalThis.retainedWorkspaceStore
    ),
    true
  )
  assert.equal(
    (await page.evaluate(() => globalThis.syntheticVoice.stats())).requests,
    1
  )
  assert.equal(f.provider.responses.length, 0)
  const result = await f.api.request(
    "GET",
    `/v1/conversations/${f.conversation.id}/voice-sessions/${session}`
  )
  // The relay disconnect may settle the session before the explicit end joins.
  assert.ok(["ended", "interrupted"].includes(result.json().status))
})
