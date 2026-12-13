import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import process from "node:process"
import { Buffer } from "node:buffer"
const { queueMicrotask } = globalThis
import { Redis } from "ioredis"
import { WebSocket } from "ws"
import { startService } from "@conversations/service-runtime"
import { VoiceProviderError } from "@conversations/voice-provider"
import { encodeVoiceFrame, decodeVoiceFrame } from "@conversations/shared"
import {
  loadVoiceConfig,
  redisConnectionOptions,
} from "@conversations/service-runtime"
import { createVoiceRelay } from "../../dist/voice.js"
import {
  createConversationApi,
  frontendOrigin,
} from "../conversation-fixture.mjs"

export const origin = frontendOrigin
export function deferred() {
  let resolve, reject
  const promise = new Promise((a, b) => {
    resolve = a
    reject = b
  })
  void promise.catch(() => {})
  return { promise, resolve, reject }
}
export async function until(fn) {
  const end = Date.now() + 10000
  while (Date.now() < end) {
    const v = await fn()
    if (v) return v
    await delay(10)
  }
  throw new Error("Voice fixture state deadline")
}
export function fakeProvider(options = {}, hub) {
  const responses = hub?.responses ?? [],
    transcriptions = hub?.transcriptions ?? []
  const localResponses = []
  let closed = false
  return {
    responses,
    transcriptions,
    transcribe(pcm, signal) {
      const job = deferred()
      const item = { pcm: Buffer.from(pcm), signal, job }
      transcriptions.push(item)
      const abort = () => {
        if (!options.ignoreAbort)
          job.reject(
            options.abortError
              ? new globalThis.DOMException(
                  "PRIVATE_ABORT_ERROR_CANARY",
                  "AbortError"
                )
              : new VoiceProviderError("interrupted")
          )
      }
      signal.addEventListener("abort", abort, { once: true })
      if (signal.aborted) abort()
      if (!options.holdAsr)
        queueMicrotask(() =>
          options.asrFailure
            ? job.reject(
                Object.assign(new VoiceProviderError(options.asrFailure), {
                  message:
                    options.asrFailureMessage ?? "PRIVATE_ASR_FAILURE_CANARY",
                })
              )
            : job.resolve(options.userText ?? "Repeat this.")
        )
      return job.promise.finally(() =>
        signal.removeEventListener("abort", abort)
      )
    },
    openResponse(opts) {
      if (closed) throw new VoiceProviderError("provider_unavailable")
      const result = deferred(),
        ready = deferred()
      const item = {
        opts,
        result,
        ready,
        frames: [],
        ended: false,
        closeCalls: 0,
      }
      responses.push(item)
      localResponses.push(item)
      ready.resolve()
      const response = {
        ready: ready.promise,
        result: result.promise,
        pushAudio(pcm) {
          item.frames.push(Buffer.from(pcm))
        },
        endInput() {
          item.ended = true
          if (options.auto) queueMicrotask(() => finish(responses.length - 1))
        },
        async close() {
          item.closeCalls++
          result.reject(new VoiceProviderError("interrupted"))
          await options.closeBarrier?.promise
          if (options.closeFailure)
            throw new VoiceProviderError("provider_error")
        },
      }
      item.response = response
      return response
    },
    async close() {
      closed = true
      if (options.asrUnjoined) throw new VoiceProviderError("provider_error")
      await Promise.all(localResponses.map((r) => r.response.close()))
    },
    finish,
  }
  function finish(index = 0, text = "Reply safely.") {
    const item = responses[index]
    item.opts.onOutput({ type: "audio", frame: 1, pcm: Buffer.alloc(4800, 3) })
    item.opts.onOutput({ type: "transcript", content: text })
    item.result.resolve({ transcript: text, finalFrame: 1 })
  }
}

export async function fixture(t, options = {}) {
  const redis = new Redis({
    ...redisConnectionOptions(
      process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56379"
    ),
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: 1000,
    lazyConnect: true,
  })
  redis.on("error", () => {})
  await redis.connect()
  const provider = {
    responses: [],
    transcriptions: [],
    finish(index = 0, text = "Reply safely.") {
      const item = this.responses[index]
      item.opts.onOutput({
        type: "audio",
        frame: 1,
        pcm: Buffer.alloc(4800, 3),
      })
      item.opts.onOutput({ type: "transcript", content: text })
      item.result.resolve({ transcript: text, finalFrame: 1 })
    },
  }
  const factory =
    options.providerFactory ?? (() => fakeProvider(options.fake, provider))
  const config = loadVoiceConfig({
    NODE_ENV: "test",
    VOICE_PUBLIC_URL: "ws://localhost:4300/v1/voice/audio",
    VOICE_REDIS_PREFIX: "voice_test_" + randomUUID().replaceAll("-", ""),
    VOICE_ACCESS_CHECK_MS: "1000",
    VOICE_HEARTBEAT_MS: "1000",
  })
  const api = await createConversationApi(t, {
    environment: options.environment,
    tokenSeconds: options.tokenSeconds,
    allowCloseFailure: options.allowCloseFailure,
    diagnostics: options.diagnostics,
    realtime: options.realtime
      ? (store, auth) => options.realtime(store, auth, redis)
      : undefined,
    voice: (store, auth) =>
      createVoiceRelay({
        store,
        auth,
        redis,
        config: options.disabled ? undefined : config,
        providerFactory: options.disabled ? undefined : factory,
        diagnostics: options.diagnostics,
      }),
  })
  if (api.serviceConfig.PUBLIC_PORT !== undefined)
    await startService(api.app, api.serviceConfig)
  else await api.app.listen({ host: "127.0.0.1", port: 0 })
  config.publicUrl =
    "ws://127.0.0.1:" + api.app.server.address().port + "/v1/voice/audio"
  const clients = new Set()
  t.after(async () => {
    for (const ws of clients) ws.terminate()
    await api.app.close().catch(() => {})
    if (redis.status === "ready") {
      const keys = await redis.keys(config.redisPrefix + ":*")
      if (keys.length) await redis.del(...keys)
    }
    redis.disconnect()
  })
  const path = (c, s) =>
    "/v1/conversations/" + c + "/voice-sessions" + (s ? "/" + s : "")
  async function start(c, requestId = randomUUID(), actor = "alice") {
    return api.request("POST", path(c), { clientRequestId: requestId }, actor)
  }
  async function ticket(c, s, actor = "alice", extra = {}) {
    return api.request("POST", path(c, s) + "/audio-ticket", {}, actor, {
      origin,
      ...extra,
    })
  }
  async function open(c, s, options = {}) {
    const { issued: supplied, ...socketOptions } = options
    const issued = supplied ?? (await ticket(c, s)).json()
    const ws = new WebSocket(issued.url, { origin, ...socketOptions }),
      frames = [],
      audio = []
    clients.add(ws)
    ws.on("error", () => {})
    ws.on("message", (raw, binary) =>
      binary
        ? audio.push(decodeVoiceFrame(raw, "output"))
        : frames.push(JSON.parse(raw.toString()))
    )
    ws.on("close", () => clients.delete(ws))
    await until(() => frames.some((x) => x.type === "session.ready"))
    return {
      ws,
      frames,
      audio,
      issued,
      send: (value) => ws.send(JSON.stringify({ version: 1, ...value })),
      async activity(requestId = randomUUID()) {
        ws.send(
          JSON.stringify({
            version: 1,
            type: "activity.start",
            clientRequestId: requestId,
          })
        )
        return until(
          () =>
            frames.findLast(
              (x) =>
                x.type === "activity.registered" &&
                x.activity.clientRequestId === requestId
            )?.activity
        )
      },
      pcm(a, sequence = 1, bytes = 3200) {
        ws.send(
          encodeVoiceFrame(
            { activityId: a.activityId, sequence, pcm: Buffer.alloc(bytes, 4) },
            "input"
          )
        )
      },
    }
  }
  return { ...api, provider, config, redis, path, start, ticket, open, clients }
}
