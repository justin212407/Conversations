import assert from "node:assert/strict"
import { test } from "node:test"
import { fork } from "node:child_process"
import { createHash } from "node:crypto"
import { Buffer } from "node:buffer"
import { URL } from "node:url"
import process from "node:process"
import { BoundedLookup } from "@conversations/service-runtime"
import { VoiceProviderError } from "../dist/index.js"
import { providerWithTransport } from "../dist/provider.js"
import { googleSettings } from "../dist/transport.js"
import { fixture, key, output, response, waitFor } from "./fixtures/harness.mjs"
const { AbortController } = globalThis

const isCode = (code) => (error) =>
  error instanceof VoiceProviderError && error.code === code

test("ASR and Live abort join the actual blocked native lookup child before settling", async (t) => {
  for (const kind of ["ASR", "Live"])
    await t.test(kind, async () => {
      let child
      let exited = false
      let lookups = 0
      const provider = providerWithTransport(key, {
        ...googleSettings,
        asrUrl: "http://owned-test.invalid:12345/transcribe",
        liveUrl: "ws://owned-test.invalid:12345/live",
        lookup: () =>
          new BoundedLookup({
            worker: new URL("./fixtures/pending-lookup.mjs", import.meta.url),
            launch(module, options) {
              lookups++
              child = fork(module, [], options)
              child.once("exit", () => {
                exited = true
              })
              return child
            },
          }),
      })
      const controller = new AbortController()
      const emitted = []
      const live =
        kind === "Live"
          ? provider.openResponse({
              context: [],
              signal: controller.signal,
              onOutput: (event) => emitted.push(event),
            })
          : undefined
      const result =
        live?.result ?? provider.transcribe(Buffer.alloc(2), controller.signal)
      await waitFor(() => child?.pid)
      controller.abort()
      await assert.rejects(result, isCode("interrupted"))
      assert.equal(exited, true)
      assert.equal(lookups, 1)
      assert.throws(
        () => process.kill(child.pid, 0),
        (error) => error.code === "ESRCH"
      )
      assert.deepEqual(emitted, [])
      await provider.close()
    })
})

test("a late lookup callback after abort cannot create a transport connection", async (t) => {
  let lookupCallback
  let closeCount = 0
  const { settings, server, requests } = await fixture(t)
  const provider = providerWithTransport(key, {
    ...settings,
    asrUrl: settings.asrUrl.replace("127.0.0.1", "late-lookup.invalid"),
    lookup: () => ({
      lookup(_hostname, _options, callback) {
        lookupCallback = callback
      },
      async close() {
        closeCount++
        // A badly delayed completion still reaches the agent's closed guard.
        lookupCallback?.(null, [{ address: "127.0.0.1", family: 4 }])
      },
    }),
  })
  const controller = new AbortController()
  const result = provider.transcribe(Buffer.alloc(2), controller.signal)
  await waitFor(() => lookupCallback !== undefined)
  controller.abort()
  await assert.rejects(result, isCode("interrupted"))
  await provider.close()
  assert.equal(closeCount, 1)
  assert.equal(requests.length, 0)
  assert.equal(
    await new Promise((resolve) =>
      server.getConnections((_err, count) => resolve(count))
    ),
    0
  )
})

test("native lookup deadline kills an unresponsive child and joins exit before HTTP failure", async () => {
  let child
  let exitSignal
  const provider = providerWithTransport(key, {
    ...googleSettings,
    asrUrl: "http://owned-test.invalid:12345/transcribe",
    lookup: () =>
      new BoundedLookup({
        worker: new URL("./fixtures/pending-lookup.mjs", import.meta.url),
        launch(module, options) {
          child = fork(module, [], options)
          child.once("exit", (_code, signal) => {
            exitSignal = signal
          })
          return child
        },
      }),
  })
  await assert.rejects(
    provider.transcribe(Buffer.alloc(2), new AbortController().signal),
    isCode("provider_unavailable")
  )
  assert.equal(exitSignal, "SIGKILL")
  assert.throws(
    () => process.kill(child.pid, 0),
    (error) => error.code === "ESRCH"
  )
  await provider.close()
})

test("hanging WebSocket upgrade times out and joins the actual pending socket", async (t) => {
  const { provider, rawSockets } = await fixture(t, {
    upgrade() {},
    settings: { setupMs: 40 },
  })
  const { live } = response(provider)
  live.pushAudio(Buffer.alloc(2))
  await assert.rejects(live.result, isCode("timeout"))
  await provider.close()
  await waitFor(() => rawSockets.size === 0)
})

function textFrame(value) {
  const body = Buffer.from(JSON.stringify(value))
  const header =
    body.length < 126
      ? Buffer.from([0x81, body.length])
      : Buffer.from([0x81, 126, body.length >> 8, body.length & 255])
  return Buffer.concat([header, body])
}

test("peer close refusal joins within budget and cancellation during that join cannot complete", async (t) => {
  for (const abort of [false, true])
    await t.test(abort ? "cancel during close" : "normal", async (t) => {
      let remote
      const { provider, rawSockets } = await fixture(t, {
        upgrade(req, socket) {
          remote = socket
          const accept = createHash("sha1")
            .update(
              req.headers["sec-websocket-key"] +
                "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
            )
            .digest("base64")
          socket.write(
            "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " +
              accept +
              "\r\n\r\n"
          )
          socket.write(textFrame({ setupComplete: {} }))
          // Drain all frames, deliberately refusing to echo a close control frame.
          socket.on("data", () => {})
        },
      })
      const { live, controller, emitted } = response(provider)
      live.pushAudio(Buffer.alloc(2))
      live.endInput()
      await live.ready
      const start = Date.now()
      remote.write(textFrame(output()))
      if (abort) {
        await waitFor(() => emitted.length === 3)
        controller.abort()
        await assert.rejects(live.result, isCode("interrupted"))
      } else
        assert.deepEqual(await live.result, {
          transcript: "Ready.",
          finalFrame: 2,
        })
      assert.ok(Date.now() - start >= 80)
      await waitFor(() => rawSockets.size === 0)
      await provider.close()
    })
})

test("forty concurrent owners exclude another call until actual cleanup releases capacity", async (t) => {
  const { provider, requests } = await fixture(t, {
    http() {},
    settings: { transcriptionMs: 2000 },
  })
  const controls = Array.from({ length: 40 }, () => new AbortController())
  const work = controls.map((controller) =>
    provider.transcribe(Buffer.alloc(2), controller.signal)
  )
  for (const result of work) void result.catch(() => {})
  await waitFor(() => requests.length === 40)
  await assert.rejects(
    provider.transcribe(Buffer.alloc(2), new AbortController().signal),
    isCode("provider_unavailable")
  )
  controls[0].abort()
  await assert.rejects(work[0], isCode("interrupted"))
  const replacement = new AbortController()
  const next = provider.transcribe(Buffer.alloc(2), replacement.signal)
  void next.catch(() => {})
  await waitFor(() => requests.length === 41)
  controls.forEach((controller) => controller.abort())
  replacement.abort()
  await Promise.all(
    work.map((result) => assert.rejects(result, isCode("interrupted")))
  )
  await assert.rejects(next, isCode("interrupted"))
  await provider.close()
})

test("failed cleanup remains observable and retains admission ownership", async () => {
  const provider = providerWithTransport(key, {
    ...googleSettings,
    lookup: () => ({
      lookup() {},
      async close() {
        throw new Error("private cleanup details")
      },
    }),
  })
  const controller = new AbortController()
  controller.abort()
  const responses = Array.from({ length: 40 }, () =>
    provider.openResponse({
      context: [],
      signal: controller.signal,
      onOutput() {},
    })
  )
  await Promise.all(
    responses.map((live) =>
      assert.rejects(live.result, isCode("provider_error"))
    )
  )
  assert.throws(
    () =>
      provider.openResponse({
        context: [],
        signal: controller.signal,
        onOutput() {},
      }),
    isCode("provider_unavailable")
  )
  await assert.rejects(responses[0].close(), isCode("provider_error"))
  await assert.rejects(provider.close(), isCode("provider_error"))
})
