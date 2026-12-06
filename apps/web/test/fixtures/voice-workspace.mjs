import assert from "node:assert/strict"
import process from "node:process"
import { createRequire } from "node:module"
import { createServer } from "node:http"
import { randomBytes, randomUUID } from "node:crypto"
import { Buffer } from "node:buffer"
import { mkdtemp, readFile, chmod, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { chromium } from "playwright"
import { createConversationApi } from "../../../api/test/conversation-fixture.mjs"
import {
  fakeProvider,
  until,
} from "../../../api/test/fixtures/voice-fixture.mjs"
import { createVoiceRelay } from "../../../api/dist/voice.js"
import {
  createRealtimeApi,
  createEventRelay,
} from "../../../api/dist/realtime.js"
import { createGateway } from "../../../realtime/dist/gateway.js"
import { createTextRuntime } from "../../../worker/dist/text-runtime.js"
import {
  loadVoiceConfig,
  loadRealtimeConfig,
  redisConnectionOptions,
} from "../../../../packages/service-runtime/dist/index.js"
import { TEXT_GENERATION_QUEUE } from "@conversations/shared"

const require = createRequire(
  new URL("../../../api/package.json", import.meta.url)
)
const { Redis } = require("ioredis")
const { Queue } = createRequire(
  new URL("../../../worker/package.json", import.meta.url)
)("bullmq")
const execute = promisify(execFile)

/** Actual rendered session/store/API/WS/PG; only account inputs and provider/audio source are synthetic. */
export async function voiceWorkspaceFixture(t, browserOptions = {}) {
  const cleanup = []
  t.after(async () => {
    let failures = 0
    for (const close of cleanup.reverse()) {
      try {
        await close()
      } catch {
        failures++
      }
    }
    assert.equal(failures, 0, "Owned voice workspace fixture cleanup failed")
  })
  const directory = await mkdtemp(
    join(tmpdir(), "conversations-voice-workspace-test-")
  )
  await chmod(directory, 0o700)
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  await execute(
    process.execPath,
    [
      new URL("../build-browser-fixture.mjs", import.meta.url).pathname,
      directory,
      "service",
    ],
    { timeout: 60000 }
  )
  const html =
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Conversations voice workspace fixture</title><link rel="stylesheet" href="/fixture.css"><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>'
  const frontend = createServer(async (req, res) => {
    try {
      if (req.url === "/voice-capture-worklet.js") {
        res.setHeader("content-type", "text/javascript")
        res.end(
          await readFile(
            new URL("../../public/voice-capture-worklet.js", import.meta.url)
          )
        )
      } else if (req.url === "/fixture.js" || req.url === "/fixture.css") {
        res.setHeader(
          "content-type",
          req.url.endsWith(".js") ? "text/javascript" : "text/css"
        )
        res.end(await readFile(join(directory, req.url.slice(1))))
      } else if (
        req.url === "/conversations" ||
        /^\/conversations\/[a-f0-9-]+$/.test(req.url)
      ) {
        res.setHeader("content-type", "text/html")
        res.end(html)
      } else {
        res.writeHead(404)
        res.end()
      }
    } catch {
      res.writeHead(500)
      res.end()
    }
  })
  await new Promise((r) => frontend.listen(0, "127.0.0.1", r))
  cleanup.push(async () => {
    frontend.closeAllConnections()
    await new Promise((r) => frontend.close(r))
  })
  const origin = "http://127.0.0.1:" + frontend.address().port
  // eslint-disable-next-line turbo/no-undeclared-env-vars -- Isolated test infrastructure, never bundled into the application.
  const redisUrl = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56379"
  const redis = new Redis({
    ...redisConnectionOptions(redisUrl),
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: 1000,
  })
  redis.on("error", () => {})
  await redis.connect()
  const prefix = "voice_workspace_test_" + randomUUID().replaceAll("-", "")
  cleanup.push(async () => {
    try {
      const keys = await redis.keys(prefix + "*")
      if (keys.length) await redis.del(...keys)
    } finally {
      redis.disconnect()
    }
  })
  const voiceConfig = loadVoiceConfig({
    NODE_ENV: "test",
    VOICE_PUBLIC_URL: "ws://127.0.0.1:4300/v1/voice/audio",
    VOICE_REDIS_PREFIX: prefix + "voice",
    CLERK_AUTHORIZED_PARTIES: origin,
    VOICE_ACCESS_CHECK_MS: "1000",
    VOICE_HEARTBEAT_MS: "1000",
  })
  const realtimeConfig = loadRealtimeConfig({
    NODE_ENV: "test",
    REALTIME_INTERNAL_SECRET: randomBytes(32).toString("base64url"),
    REALTIME_REDIS_PREFIX: prefix + "history",
    CLERK_AUTHORIZED_PARTIES: origin,
    REALTIME_ACCESS_CHECK_MS: "1000",
    REALTIME_HEARTBEAT_MS: "1000",
  })
  const provider = { responses: [], transcriptions: [] }
  const mode = { responseFrames: 3, asrFailure: null }
  const api = await createConversationApi(
    { after: (fn) => cleanup.push(fn) },
    {
      voice(store, auth) {
        // Two explicitly allowed local origins; JWT verification still uses actual RSA.
        auth.authorizedParties.push(origin)
        return createVoiceRelay({
          store,
          redis,
          auth,
          config: voiceConfig,
          providerFactory() {
            const adapter = fakeProvider(
              { asrFailure: mode.asrFailure },
              provider
            )
            const open = adapter.openResponse
            adapter.openResponse = (options) => {
              const response = open(options)
              const item = provider.responses.at(-1)
              const end = response.endInput
              response.endInput = () => {
                end()
                queueMicrotask(() => {
                  if (options.signal.aborted) return
                  for (let frame = 1; frame <= mode.responseFrames; frame++)
                    options.onOutput({
                      type: "audio",
                      frame,
                      pcm: Buffer.alloc(4800, 4),
                    })
                  options.onOutput({
                    type: "transcript",
                    content:
                      "Your completed context stays in this conversation.",
                  })
                  item.result.resolve({
                    transcript:
                      "Your completed context stays in this conversation.",
                    finalFrame: mode.responseFrames,
                  })
                })
              }
              return response
            }
            return adapter
          },
        })
      },
      realtime: (store, auth) =>
        createRealtimeApi({ redis, store, auth, config: realtimeConfig }),
    }
  )
  await api.app.listen({ host: "127.0.0.1", port: 0 })
  const apiUrl = "http://127.0.0.1:" + api.app.server.address().port
  voiceConfig.publicUrl = apiUrl.replace("http:", "ws:") + "/v1/voice/audio"
  realtimeConfig.REALTIME_API_URL = apiUrl
  const gatewayServer = createServer((_req, res) => res.end("ok"))
  const gateway = createGateway({
    server: gatewayServer,
    redisUrl,
    config: realtimeConfig,
  })
  await new Promise((r) => gatewayServer.listen(0, "127.0.0.1", r))
  realtimeConfig.REALTIME_PUBLIC_URL =
    "ws://127.0.0.1:" + gatewayServer.address().port + "/v1/connect"
  cleanup.push(async () => {
    gateway.stop()
    await gateway.close()
    gatewayServer.closeAllConnections()
    await new Promise((r) => gatewayServer.close(r))
  })
  const relay = createEventRelay(api.store, redis)
  relay.start()
  cleanup.push(async () => {
    relay.stop()
    await relay.close()
  })
  const runtime = createTextRuntime({
    store: api.store,
    redisUrl,
    prefix: prefix + "jobs",
    timeoutMs: 5000,
    provider: {
      available: true,
      async *stream() {
        yield "Text remains available after voice."
      },
    },
  })
  runtime.start()
  cleanup.push(async () => {
    await runtime.stopIntake()
    await runtime.close()
    const queue = new Queue(TEXT_GENERATION_QUEUE, {
      prefix: prefix + "jobs",
      connection: {
        ...redisConnectionOptions(redisUrl),
        maxRetriesPerRequest: 1,
      },
    })
    try {
      await queue.obliterate({ force: true })
    } finally {
      await queue.close()
    }
  })
  await until(async () => {
    try {
      await gateway.check()
      return true
    } catch {
      return false
    }
  })
  const conversation = await api.create("Voice architecture notebook")
  // Native WebAudio runs against Chromium's fake output stream, independently
  // of host speaker availability. This synthetic gate never proves hearing.
  // https://chromium.googlesource.com/chromium/src/+/HEAD/media/base/media_switches.cc
  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-audio-output"],
  })
  cleanup.push(() => browser.close())
  const context = await browser.newContext(browserOptions)
  await context.exposeBinding(
    "regressionToken",
    (_source, actor) => api.tokens[actor] ?? null
  )
  await context.addInitScript(
    ({ apiUrl }) => {
      globalThis.regressionConfig = { apiUrl }
      let current, gain, stream
      const streams = [],
        sources = []
      const counters = { requests: 0, denied: false }
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: async () => {
          counters.requests++
          if (counters.denied)
            throw new DOMException(
              "Synthetic permission denial",
              "NotAllowedError"
            )
          if (current) await current.close()
          current = new globalThis.AudioContext({ sampleRate: 48000 })
          sources.push(current)
          const oscillator = current.createOscillator()
          oscillator.frequency.value = 440
          gain = current.createGain()
          gain.gain.value = 0
          const destination = current.createMediaStreamDestination()
          oscillator.connect(gain).connect(destination)
          oscillator.start()
          await current.resume()
          stream = destination.stream
          streams.push(stream)
          return stream
        },
      })
      globalThis.syntheticVoice = {
        speak: (value) => {
          gain.gain.value = value
        },
        deny: (value) => {
          counters.denied = value
        },
        stats: () => ({
          ...counters,
          tracks: streams.flatMap((s) =>
            s.getTracks().map((t) => t.readyState)
          ),
        }),
        close: async () => {
          for (const s of sources) if (s.state !== "closed") await s.close()
        },
      }
    },
    { apiUrl }
  )
  const page = await context.newPage()
  cleanup.push(async () => {
    if (!page.isClosed())
      await page
        .evaluate(() => globalThis.syntheticVoice?.close())
        .catch(() => {})
  })
  await page.goto(origin + "/conversations/" + conversation.id)
  await page.waitForFunction(
    () => globalThis.serviceFixture?.store.snapshot().phase === "live"
  )
  return { page, context, origin, api, redis, provider, mode, conversation }
}
