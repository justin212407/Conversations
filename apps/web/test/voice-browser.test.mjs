import assert from "node:assert/strict"
import { test } from "node:test"
import { createServer } from "node:http"
import { mkdtemp, readFile, rm, chmod } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build, stop } from "esbuild"
import { chromium } from "playwright"

async function fixture(t, unsupportedRate = false, rejectClose = false) {
  const directory = await mkdtemp(
    join(tmpdir(), "conversations-voice-audio-test-")
  )
  await chmod(directory, 0o700)
  let browser, server
  t.after(async () => {
    await browser?.close()
    if (server) {
      server.closeAllConnections()
      await new Promise((r) => server.close(r))
    }
    await rm(directory, { recursive: true, force: true })
  })
  try {
    await build({
      entryPoints: [
        new URL("./voice-audio-browser.ts", import.meta.url).pathname,
      ],
      outfile: join(directory, "audio.js"),
      bundle: true,
      platform: "browser",
      format: "esm",
      logLevel: "silent",
    })
  } finally {
    stop()
  }
  await chmod(join(directory, "audio.js"), 0o600)
  server = createServer(async (request, response) => {
    try {
      if (request.url === "/") {
        response.setHeader("content-type", "text/html")
        response.end(
          '<!doctype html><meta charset="utf-8"><body><script type="module" src="/audio.js"></script></body>'
        )
      } else if (
        request.url === "/audio.js" ||
        request.url === "/voice-capture-worklet.js"
      ) {
        response.setHeader("content-type", "text/javascript")
        response.end(
          await readFile(
            request.url === "/audio.js"
              ? join(directory, "audio.js")
              : new URL("../public/voice-capture-worklet.js", import.meta.url)
          )
        )
      } else {
        response.writeHead(404)
        response.end()
      }
    } catch {
      response.writeHead(500)
      response.end()
    }
  })
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()
  if (unsupportedRate)
    await page.addInitScript(
      ({ rejectClose }) => {
        const Native = globalThis.AudioContext
        globalThis.AudioContext = class extends Native {
          constructor(options) {
            super({ sampleRate: 48000 })
            this.rejectClose = rejectClose && options?.sampleRate === 16000
          }
          async close() {
            await super.close()
            if (this.rejectClose) throw new Error("Synthetic unconfirmed close")
          }
        }
      },
      { rejectClose }
    )
  await page.goto("http://127.0.0.1:" + server.address().port)
  await page.getByRole("button", { name: "Initialize synthetic audio" }).click()
  await page
    .getByRole("button", {
      name: unsupportedRate ? "Audio unavailable" : "Ready",
      exact: true,
    })
    .waitFor()
  return page
}

test("actual browser Worklet converts synthetic48k capture, groups speech and drains declared24k playback before ack", async (t) => {
  const page = await fixture(t)
  await page.evaluate(() => globalThis.voiceAudioFixture.speak(0.2))
  await page.waitForFunction(
    () => globalThis.voiceAudioFixture.stats().starts === 1
  )
  await page.waitForFunction(
    () => globalThis.voiceAudioFixture.stats().frames >= 5
  )
  await page.evaluate(() => globalThis.voiceAudioFixture.speak(0))
  await page.waitForFunction(
    () => globalThis.voiceAudioFixture.stats().ends === 1
  )
  const captured = await page.evaluate(() =>
    globalThis.voiceAudioFixture.stats()
  )
  assert.equal(captured.sourceRate, 48000)
  assert.deepEqual(captured.processingRates, [16000])
  assert.equal(captured.requested, 1)
  assert.equal(captured.malformed, 0)
  assert.ok(captured.maxSample > 3000 && captured.maxSample < 10000)
  assert.equal(captured.failures, 0)
  await page.evaluate(() => globalThis.voiceAudioFixture.play(3))
  await page.waitForTimeout(80)
  assert.equal(
    (await page.evaluate(() => globalThis.voiceAudioFixture.stats()))
      .acknowledged,
    0
  )
  await page.waitForFunction(
    () => globalThis.voiceAudioFixture.stats().acknowledged === 1
  )
  const played = await page.evaluate(() => globalThis.voiceAudioFixture.stats())
  assert.ok(played.ackAt - played.startedAt >= 250)
  assert.ok(played.ackAt - played.startedAt < 2000)
  await page.evaluate(() => globalThis.voiceAudioFixture.play(20))
  await page.waitForTimeout(50)
  await page.evaluate(() => globalThis.voiceAudioFixture.interrupt())
  await page.waitForTimeout(200)
  assert.equal(
    (await page.evaluate(() => globalThis.voiceAudioFixture.stats()))
      .acknowledged,
    0
  )
  assert.equal(
    await page.evaluate(() => globalThis.voiceAudioFixture.overflow()),
    true
  )
  await page.evaluate(() => globalThis.voiceAudioFixture.close())
  const closed = await page.evaluate(() => globalThis.voiceAudioFixture.stats())
  assert.deepEqual(closed.contextStates, ["closed"])
  assert.deepEqual(closed.tracks, ["ended"])
})

test("actual Worklet credit exhaustion reports failure and closes capture rather than dropping active PCM silently", async (t) => {
  const page = await fixture(t)
  await page.evaluate(() => globalThis.voiceAudioFixture.speak(0.2))
  await page.waitForFunction(
    () => globalThis.voiceAudioFixture.stats().starts === 1
  )
  await page.evaluate(() => globalThis.voiceAudioFixture.stall())
  await page.waitForFunction(
    () => globalThis.voiceAudioFixture.stats().failures === 1
  )
  await page.waitForFunction(() =>
    globalThis.voiceAudioFixture
      .stats()
      .contextStates.every((s) => s === "closed")
  )
  assert.deepEqual(
    (await page.evaluate(() => globalThis.voiceAudioFixture.stats())).tracks,
    ["ended"]
  )
  await page.evaluate(() => globalThis.voiceAudioFixture.close())
})

test("a platform that ignores the16k request is rejected and closes real tracks/context without relabeling samples", async (t) => {
  const page = await fixture(t, true)
  const result = await page.evaluate(() => globalThis.voiceAudioFixture.stats())
  assert.deepEqual(result.processingRates, [48000])
  assert.deepEqual(result.contextStates, ["closed"])
  assert.deepEqual(result.tracks, ["ended"])
  assert.equal(result.frames, 0)
  await page.evaluate(() => globalThis.voiceAudioFixture.close())
})

test("failed initialization retains a rejected real-context close across replacement controllers in the same document", async (t) => {
  const page = await fixture(t, true, true)
  const failed = await page.evaluate(() => globalThis.voiceAudioFixture.stats())
  assert.deepEqual(failed.contextStates, ["closed"])
  assert.deepEqual(failed.tracks, ["ended"])
  assert.equal(failed.ownership, "failed")
  const replacement = await page.evaluate(() =>
    globalThis.voiceAudioFixture.tryReplacement()
  )
  assert.equal(replacement.cleanupFailed, true)
  assert.equal(replacement.admissions, 0)
  assert.equal(
    (await page.evaluate(() => globalThis.voiceAudioFixture.stats())).requested,
    1
  )
  await page.evaluate(() => globalThis.voiceAudioFixture.close())
})

test("a rejected native source start disconnects the node and cannot acknowledge an unaccepted frame", async (t) => {
  const page = await fixture(t)
  const failed = await page.evaluate(() =>
    globalThis.voiceAudioFixture.rejectedStart()
  )
  assert.deepEqual(failed, {
    rejected: true,
    rejectedAck: true,
    disconnected: 1,
  })
  await page.waitForFunction(
    () => globalThis.voiceAudioFixture.stats().acknowledged === 1
  )
  const played = await page.evaluate(() => globalThis.voiceAudioFixture.stats())
  assert.ok(played.ackAt - played.startedAt >= 80)
  await page.evaluate(() => globalThis.voiceAudioFixture.close())
})

test("a lease closed during late permission cannot allocate a context even without an aborted signal", async (t) => {
  const page = await fixture(t)
  const cancelled = await page.evaluate(() =>
    globalThis.voiceAudioFixture.cancelledAcquisition()
  )
  assert.deepEqual(cancelled, {
    rejected: true,
    signalAborted: false,
    allocations: 0,
    tracks: ["ended"],
    ownership: "free",
  })
  await page.evaluate(() => globalThis.voiceAudioFixture.close())
})
