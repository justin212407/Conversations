import assert from "node:assert/strict"
import process from "node:process"
import { join } from "node:path"
import { test } from "node:test"
import { isDeepStrictEqual } from "node:util"
import { voiceWorkspaceFixture } from "./fixtures/voice-workspace.mjs"

function observeVoiceTimings() {
  const { document, performance, MutationObserver, WebSocket } = globalThis
  const sectionSelector = 'section[aria-label="Voice conversation"]'
  let marks
  const mark = (name) => {
    if (marks && marks[name] === undefined) marks[name] = performance.now()
  }

  document.addEventListener(
    "click",
    (event) => {
      const button = event.target?.closest?.("button")
      if (!button?.closest(sectionSelector)) return
      if (button.textContent.trim() === "Start voice")
        marks = { start: performance.now() }
      if (button.textContent.trim() === "Stop voice") mark("stop")
    },
    true
  )

  new MutationObserver(() => {
    if (!marks) return
    const controls = document.querySelector(sectionSelector)
    if (
      controls?.querySelector('[role="status"]')?.textContent ===
      "Listening — speak naturally"
    )
      mark("listening")
    if (marks.stop === undefined) return
    const enabledStart = Array.from(
      controls?.querySelectorAll("button:not(:disabled)") ?? []
    ).some((button) => button.textContent.trim() === "Start voice")
    const conversation =
      globalThis.serviceFixture?.store.snapshot().conversation
    if (enabledStart && conversation && !conversation.activeOperation)
      mark("idle")
  }).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["disabled"],
    characterData: true,
  })

  const send = WebSocket.prototype.send
  WebSocket.prototype.send = function (message) {
    const sent = send.call(this, message)
    if (
      marks &&
      typeof message === "string" &&
      new globalThis.URL(this.url).pathname === "/v1/voice/audio"
    ) {
      try {
        if (JSON.parse(message)?.type === "activity.end") mark("speechEnd")
      } catch {
        // The observer cannot make a successful send fail.
      }
    }
    return sent
  }

  const playback = globalThis.AudioBufferSourceNode.prototype
  const start = playback.start
  playback.start = function (...args) {
    const scheduled = start.apply(this, args)
    // The fixture's synthetic microphone uses an oscillator. Its starts
    // cannot be confused with an assistant playback buffer.
    if (marks?.speechEnd !== undefined && marks.stop === undefined)
      mark("playback")
    return scheduled
  }

  globalThis.readVoiceTimings = () => {
    const elapsed = (from, to) =>
      marks?.[from] === undefined || marks?.[to] === undefined
        ? null
        : Math.round(marks[to] - marks[from])
    return {
      startToListeningMs: elapsed("start", "listening"),
      speechEndedAtMs: elapsed("start", "speechEnd"),
      speechEndToFirstScheduledAudioMs: elapsed("speechEnd", "playback"),
      stopToDurableIdleMs: elapsed("stop", "idle"),
    }
  }
}

async function watchVoice(page) {
  await page.addInitScript(observeVoiceTimings)
  await page.evaluate(observeVoiceTimings)
}

async function speak(page) {
  await page.getByRole("button", { name: "Start voice", exact: true }).click()
  await page.getByText("Listening — speak naturally", { exact: true }).waitFor()
  await page.evaluate(() => globalThis.syntheticVoice.speak(0.2))
  await page.waitForTimeout(500)
  await page.evaluate(() => globalThis.syntheticVoice.speak(0))
}

function durableMessages(messages) {
  return messages.map(({ id, sequence, role, modality, state, content }) => ({
    id,
    sequence,
    role,
    modality,
    state,
    content,
  }))
}

function live(page) {
  return page.waitForFunction(
    () => globalThis.serviceFixture?.store.snapshot().phase === "live"
  )
}

async function reopen({ page, conversation }) {
  await page.reload()
  await live(page)
  await page.getByRole("link", { name: "Conversations", exact: true }).click()
  await page
    .getByRole("link", { name: "Voice architecture notebook", exact: true })
    .click()
  await page.waitForFunction((id) => {
    const state = globalThis.serviceFixture?.store.snapshot()
    return (
      state?.phase === "live" && state.conversation?.conversation?.id === id
    )
  }, conversation.id)
}

async function readHistory(page) {
  return page.evaluate(
    () => globalThis.serviceFixture.store.snapshot().conversation.messages
  )
}

async function completed(page, count) {
  await page.waitForFunction((expected) => {
    const { messages, activeOperation } =
      globalThis.serviceFixture.store.snapshot().conversation
    return (
      !activeOperation &&
      messages.length === expected &&
      messages.every((message) => message.state === "completed")
    )
  }, count)
}

async function timedVoiceTurn(t, page, turns) {
  let timing
  try {
    await speak(page)
    await page.waitForFunction(
      (expected) =>
        globalThis.serviceFixture.store
          .snapshot()
          .conversation.messages.filter(
            (message) =>
              message.modality === "voice" && message.state === "completed"
          ).length === expected,
      turns * 2
    )
    await page.getByRole("button", { name: "Stop voice", exact: true }).click()
    await page.waitForFunction(
      () => globalThis.readVoiceTimings().stopToDurableIdleMs !== null
    )
  } finally {
    timing = await page.evaluate(() => globalThis.readVoiceTimings())
    t.diagnostic(JSON.stringify({ turn: turns, ...timing }))
  }
  for (const value of Object.values(timing)) {
    assert.ok(Number.isFinite(value) && value >= 0)
  }
  assert.ok(timing.speechEndedAtMs >= timing.startToListeningMs)
}

test(
  "generated voice benchmark measures two durable playback sessions and text continuation",
  { timeout: 60000 },
  async (t) => {
    // eslint-disable-next-line turbo/no-undeclared-env-vars -- Opt-in test artifacts stay outside the repository.
    const mediaDir = process.env.VOICE_BENCHMARK_MEDIA_DIR
    const viewport = { width: 1280, height: 900 }
    const f = await voiceWorkspaceFixture(t, {
      viewport,
      ...(mediaDir ? { recordVideo: { dir: mediaDir, size: viewport } } : {}),
    })
    const { page } = f
    await watchVoice(page)
    await timedVoiceTurn(t, page, 1)
    const first = await readHistory(page)
    await reopen(f)
    const reopened = await readHistory(page)
    assert.ok(
      isDeepStrictEqual(durableMessages(reopened), durableMessages(first)),
      "Reopening changed the first session's saved history"
    )
    await timedVoiceTurn(t, page, 2)
    const context = f.provider.responses[1].opts.context
    assert.equal(context.length, 2)
    assert.ok(
      context.every(
        ({ role, content }, index) =>
          role === first[index].role && content === first[index].content
      ),
      "The resumed voice session did not receive the first session's history"
    )
    assert.equal(f.provider.transcriptions.length, 2)
    await page
      .getByRole("textbox", { name: "Message", exact: true })
      .fill("Continue this conversation in text.")
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .click()
    await completed(page, 6)
    const history = await readHistory(page)
    const { items } = (
      await f.api.request(
        "GET",
        `/v1/conversations/${f.conversation.id}/messages`
      )
    ).json()
    assert.ok(
      isDeepStrictEqual(durableMessages(items), durableMessages(history)),
      "The rendered history differs from the durable history"
    )
    assert.equal(new Set(items.map((message) => message.id)).size, 6)
    assert.deepEqual(
      items.map(({ modality, role, sequence, state }) => [
        modality,
        role,
        sequence,
        state,
      ]),
      [
        ["voice", "user", 1, "completed"],
        ["voice", "assistant", 2, "completed"],
        ["voice", "user", 3, "completed"],
        ["voice", "assistant", 4, "completed"],
        ["text", "user", 5, "completed"],
        ["text", "assistant", 6, "completed"],
      ]
    )
    const { rows } = await f.api.pool.query(
      "SELECT status, final_frame, acknowledged_frame FROM voice_activities WHERE conversation_id = $1 ORDER BY context_cutoff",
      [f.conversation.id]
    )
    assert.deepEqual(rows, [
      { status: "completed", final_frame: 3, acknowledged_frame: 3 },
      { status: "completed", final_frame: 3, acknowledged_frame: 3 },
    ])
    await reopen(f)
    assert.ok(
      isDeepStrictEqual(
        durableMessages(await readHistory(page)),
        durableMessages(items)
      ),
      "Reopening changed the completed voice and text history"
    )
    await page
      .getByRole("button", {
        name: "Start voice",
        exact: true,
        disabled: false,
      })
      .waitFor()
    if (mediaDir) {
      await page.screenshot({ path: join(mediaDir, "voice-benchmark.png") })
      await page.waitForTimeout(900)
    }
  }
)

test(
  "generated voice benchmark retains partial timing when transcription fails",
  { timeout: 45000 },
  async (t) => {
    const { page, mode, provider } = await voiceWorkspaceFixture(t)
    await watchVoice(page)
    mode.asrFailure = "provider_error"
    await speak(page)
    await page.waitForFunction(() => {
      const { messages, activeOperation } =
        globalThis.serviceFixture.store.snapshot().conversation
      return (
        !activeOperation &&
        messages.length === 2 &&
        messages.every((message) => message.state === "failed")
      )
    })
    const timing = await page.evaluate(() => globalThis.readVoiceTimings())
    t.diagnostic(JSON.stringify({ turn: 1, ...timing }))
    assert.ok(Number.isFinite(timing.startToListeningMs))
    assert.ok(Number.isFinite(timing.speechEndedAtMs))
    assert.equal(timing.speechEndToFirstScheduledAudioMs, null)
    assert.equal(timing.stopToDurableIdleMs, null)
    assert.equal(provider.transcriptions.length, 1)
  }
)
