import assert from "node:assert/strict"
import { test } from "node:test"
import { Buffer } from "node:buffer"
import {
  createGeminiVoiceProvider,
  VoiceProviderError,
  voiceProviderLimits,
} from "../dist/index.js"
import { googleSettings } from "../dist/transport.js"
import {
  asr,
  fixture,
  key,
  output,
  response,
  waitFor,
} from "./fixtures/harness.mjs"
const { AbortController } = globalThis

const code = (expected) => (error) => {
  assert.ok(error instanceof VoiceProviderError)
  assert.equal(error.code, expected)
  assert.equal(error.message, "Voice provider request failed")
  assert.equal(error.cause, undefined)
  return true
}

test("production factory fixes models/origins and validates credentials before I/O", async () => {
  assert.equal(
    googleSettings.asrUrl,
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent"
  )
  assert.equal(
    googleSettings.liveUrl,
    "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
  )
  assert.throws(
    () => createGeminiVoiceProvider({ apiKey: "bad\nkey" }),
    code("provider_unavailable")
  )
  const provider = createGeminiVoiceProvider({ apiKey: key })
  await provider.close()
  assert.throws(
    () =>
      provider.openResponse({
        context: [],
        signal: new AbortController().signal,
        onOutput() {},
      }),
    code("provider_unavailable")
  )
})

test("unary ASR sends bounded correct WAV privately and accepts one terminal schema result", async (t) => {
  const { provider, requests } = await fixture(t)
  const pcm = Buffer.from([1, 2, 3, 4])
  assert.equal(
    await provider.transcribe(pcm, new AbortController().signal),
    "Say ready."
  )
  assert.equal(requests.length, 1)
  const request = requests[0]
  assert.equal(request.url, "/transcribe")
  assert.equal(request.headers["x-goog-api-key"], key)
  assert.ok(!request.url.includes(key))
  const body = request.body
  assert.equal(body.generationConfig.responseMimeType, "application/json")
  assert.equal(body.generationConfig.candidateCount, 1)
  assert.equal(body.generationConfig.stopSequences, undefined)
  assert.equal(body.tools, undefined)
  const audio = body.contents[0].parts[0].inlineData
  assert.equal(audio.mimeType, "audio/wav")
  const wav = Buffer.from(audio.data, "base64")
  assert.equal(wav.toString("ascii", 0, 4), "RIFF")
  assert.equal(wav.readUInt32LE(4), 40)
  assert.equal(wav.toString("ascii", 8, 16), "WAVEfmt ")
  assert.equal(wav.readUInt16LE(20), 1)
  assert.equal(wav.readUInt16LE(22), 1)
  assert.equal(wav.readUInt32LE(24), 16000)
  assert.equal(wav.readUInt32LE(28), 32000)
  assert.equal(wav.readUInt16LE(32), 2)
  assert.equal(wav.readUInt16LE(34), 16)
  assert.equal(wav.readUInt32LE(40), 4)
  assert.deepEqual(wav.subarray(44), pcm)
})

test("ASR accepts opaque thoughtSignature metadata on one terminal text part and returns only its transcript", async (t) => {
  const value = asr("Say ready."),
    signature = "SYNTHETIC_OPAQUE_SIGNATURE_CANARY:not-base64"
  value.candidates[0].content.parts[0].thoughtSignature = signature
  const { provider, requests } = await fixture(t, {
    http(_req, res) {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify(value))
    },
  })
  const transcript = await provider.transcribe(
    Buffer.alloc(2),
    new AbortController().signal
  )
  assert.equal(transcript, "Say ready.")
  assert.ok(!transcript.includes(signature))
  assert.equal(requests.length, 1)
})

test("signed ASR text still rejects malformed metadata, hidden content and invalid terminal/schema responses without retries", async (t) => {
  const cases = [
    [
      "null signature",
      (_value, part) => {
        part.thoughtSignature = null
      },
    ],
    [
      "numeric signature",
      (_value, part) => {
        part.thoughtSignature = 1
      },
    ],
    [
      "boolean signature",
      (_value, part) => {
        part.thoughtSignature = false
      },
    ],
    [
      "array signature",
      (_value, part) => {
        part.thoughtSignature = []
      },
    ],
    [
      "object signature",
      (_value, part) => {
        part.thoughtSignature = {}
      },
    ],
    [
      "unknown part field",
      (_value, part) => {
        part.extra = true
      },
    ],
    [
      "hidden thought",
      (_value, part) => {
        part.thought = true
      },
    ],
    [
      "tool content",
      (_value, part) => {
        part.functionCall = {}
      },
    ],
    [
      "inline content",
      (_value, part) => {
        part.inlineData = {}
      },
    ],
    [
      "multipart content",
      (value) => {
        value.candidates[0].content.parts.push({ text: "extra" })
      },
    ],
    [
      "blocked candidate",
      (value) => {
        value.candidates[0].safetyRatings = [{ blocked: true }]
      },
    ],
    [
      "nonterminal candidate",
      (value) => {
        value.candidates[0].finishReason = "MAX_TOKENS"
      },
    ],
    [
      "extra candidate",
      (value) => {
        value.candidates.push(asr().candidates[0])
      },
    ],
    [
      "extra transcript property",
      (_value, part) => {
        part.text = '{"transcript":"Say ready.","extra":true}'
      },
    ],
    [
      "oversized metadata response",
      (_value, part) => {
        part.thoughtSignature = "x".repeat(voiceProviderLimits.responseBytes)
      },
    ],
  ]
  for (const [name, mutate] of cases)
    await t.test(name, async (t) => {
      const value = asr(),
        part = value.candidates[0].content.parts[0]
      part.thoughtSignature = "SYNTHETIC_OPAQUE_SIGNATURE_CANARY"
      mutate(value, part)
      const { provider, requests } = await fixture(t, {
        http(_req, res) {
          res.writeHead(200, { "content-type": "application/json" })
          res.end(JSON.stringify(value))
        },
      })
      await assert.rejects(
        provider.transcribe(Buffer.alloc(2), new AbortController().signal),
        code("provider_error")
      )
      assert.equal(requests.length, 1)
    })
})

test("ASR rejects malformed, blocked, truncated, empty and extra candidate/schema output without retries", async (t) => {
  const cases = [
    {},
    { ...asr(), promptFeedback: { blockReason: "SAFETY" } },
    { candidates: [{ ...asr().candidates[0], finishReason: "MAX_TOKENS" }] },
    { candidates: [asr().candidates[0], asr().candidates[0]] },
    {
      candidates: [
        { ...asr().candidates[0], safetyRatings: [{ blocked: true }] },
      ],
    },
    { candidates: [{ ...asr().candidates[0], safetyRatings: [null] }] },
    {
      candidates: [
        { ...asr().candidates[0], safetyRatings: [{ blocked: "false" }] },
      ],
    },
    { ...asr(), promptFeedback: "malformed" },
    { ...asr(), promptFeedback: { safetyRatings: [{ blocked: true }] } },
    asr(""),
    {
      candidates: [
        {
          ...asr().candidates[0],
          content: {
            role: "model",
            parts: [{ text: '{"transcript":"ok","extra":true}' }],
          },
        },
      ],
    },
    {
      candidates: [
        {
          ...asr().candidates[0],
          content: { role: "model", parts: [{ text: "not JSON" }] },
        },
      ],
    },
    {
      candidates: [
        {
          ...asr().candidates[0],
          content: {
            role: "model",
            parts: [{ text: '{"transcript":"ok"}', functionCall: {} }],
          },
        },
      ],
    },
  ]
  for (const value of cases)
    await t.test(JSON.stringify(value).slice(0, 90), async (t) => {
      const { provider, requests } = await fixture(t, {
        http(_req, res) {
          res.end(JSON.stringify(value))
        },
      })
      await assert.rejects(
        provider.transcribe(Buffer.alloc(2), new AbortController().signal),
        code("provider_error")
      )
      assert.equal(requests.length, 1)
    })
})

test("ASR size/status/redirect failures remain fixed, private, one attempt", async (t) => {
  for (const status of [302, 401, 429, 500])
    await t.test(String(status), async (t) => {
      const { provider, requests } = await fixture(t, {
        http(_req, res) {
          res.writeHead(status, { location: "http://forbidden.invalid/key" })
          res.end("raw sensitive provider details")
        },
      })
      await assert.rejects(
        provider.transcribe(Buffer.alloc(2), new AbortController().signal),
        code("provider_error")
      )
      assert.equal(requests.length, 1)
    })
  await t.test("body limit", async (t) => {
    const { provider } = await fixture(t, {
      http(_req, res) {
        res.end("x".repeat(voiceProviderLimits.responseBytes + 1))
      },
    })
    await assert.rejects(
      provider.transcribe(Buffer.alloc(2), new AbortController().signal),
      code("provider_error")
    )
  })
  await t.test("invalid UTF8", async (t) => {
    const { provider } = await fixture(t, {
      http(_req, res) {
        const body = JSON.stringify(asr("VALID"))
        res.end(
          Buffer.concat([
            Buffer.from(body.slice(0, body.indexOf("VALID"))),
            Buffer.from([0xff]),
            Buffer.from(body.slice(body.indexOf("VALID") + 5)),
          ])
        )
      },
    })
    await assert.rejects(
      provider.transcribe(Buffer.alloc(2), new AbortController().signal),
      code("provider_error")
    )
  })
  await t.test("transcript code points", async (t) => {
    const { provider } = await fixture(t, {
      http(_req, res) {
        res.end(JSON.stringify(asr("🌲".repeat(16001))))
      },
    })
    await assert.rejects(
      provider.transcribe(Buffer.alloc(2), new AbortController().signal),
      code("output_limit")
    )
  })
})

test("invalid PCM rejects before a request and aborted ASR starts no request", async (t) => {
  const { provider, requests } = await fixture(t)
  for (const value of [Buffer.alloc(0), Buffer.alloc(1), Buffer.alloc(960002)])
    await assert.rejects(
      provider.transcribe(value, new AbortController().signal),
      code("provider_error")
    )
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    provider.transcribe(Buffer.alloc(2), controller.signal),
    code("interrupted")
  )
  assert.equal(requests.length, 0)
})

test("ASR abort and deadline destroy actual hanging request ownership", async (t) => {
  for (const abort of [true, false])
    await t.test(abort ? "abort" : "deadline", async (t) => {
      const { provider, requests, server, rawSockets } = await fixture(t, {
        http() {},
        settings: { transcriptionMs: 50 },
      })
      const controller = new AbortController()
      const result = provider.transcribe(Buffer.alloc(2), controller.signal)
      await waitFor(() => requests.length === 1)
      if (abort) controller.abort()
      await assert.rejects(result, code(abort ? "interrupted" : "timeout"))
      await provider.close()
      await waitFor(() => rawSockets.size === 0)
      assert.equal(
        await new Promise((resolve) =>
          server.getConnections((_err, count) => resolve(count))
        ),
        0
      )
    })
})

test("Live exact explicit history/manual audio setup, bounded pre-ready queue and co-occurring output", async (t) => {
  const { provider, requests, messages, sockets } = await fixture(t)
  const { live, emitted } = response(provider, {
    context: [
      { role: "user", content: "Code?" },
      { role: "assistant", content: "CEDAR73" },
    ],
  })
  const pcm = Buffer.alloc(3200, 3)
  live.pushAudio(pcm)
  pcm.fill(9) // Accepted setup frames are immutable copies.
  live.endInput()
  await live.ready
  assert.deepEqual(await live.result, { transcript: "Ready.", finalFrame: 2 })
  // The client has joined its close; the peer's close event is observed on a
  // separate event-loop turn and is not synchronized with result resolution.
  await waitFor(() => sockets.size === 0)
  assert.equal(sockets.size, 0)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].headers["x-goog-api-key"], key)
  assert.equal(messages[0].setup.model, "models/gemini-3.8-live")
  assert.deepEqual(messages[0].setup.historyConfig, {
    initialHistoryInClientContent: true,
  })
  assert.deepEqual(messages[0].setup.generationConfig, {
    responseModalities: ["AUDIO"],
  })
  assert.deepEqual(messages[0].setup.realtimeInputConfig, {
    automaticActivityDetection: { disabled: true },
  })
  assert.deepEqual(messages[1], {
    clientContent: {
      turns: [
        { role: "user", parts: [{ text: "Code?" }] },
        { role: "model", parts: [{ text: "CEDAR73" }] },
      ],
      turnComplete: true,
    },
  })
  assert.deepEqual(messages[2], { realtimeInput: { activityStart: {} } })
  assert.equal(messages[3].realtimeInput.audio.mimeType, "audio/pcm;rate=16000")
  assert.deepEqual(
    Buffer.from(messages[3].realtimeInput.audio.data, "base64"),
    Buffer.alloc(3200, 3)
  )
  assert.deepEqual(messages[4], { realtimeInput: { activityEnd: {} } })
  assert.deepEqual(
    emitted.map(({ type, frame, pcm, content }) => ({
      type,
      frame,
      bytes: pcm?.length,
      content,
    })),
    [
      { type: "audio", frame: 1, bytes: 4800, content: undefined },
      { type: "audio", frame: 2, bytes: 1202, content: undefined },
      {
        type: "transcript",
        frame: undefined,
        bytes: undefined,
        content: "Ready.",
      },
    ]
  )
  await live.close()
  assert.throws(() => live.pushAudio(Buffer.alloc(2)), code("interrupted"))
})

test("empty history and binary JSON are accepted; native input captions remain nonauthoritative", async (t) => {
  const { provider, messages } = await fixture(t, {
    message(data, socket) {
      if (data.setup)
        socket.send(Buffer.from(JSON.stringify({ setupComplete: {} })))
      if (data.realtimeInput?.activityEnd) {
        socket.send(
          Buffer.from(
            JSON.stringify({
              serverContent: {
                inputTranscription: { text: "wrong native user caption" },
              },
            })
          )
        )
        socket.send(Buffer.from(JSON.stringify(output("Verified response."))))
      }
    },
  })
  const { live, emitted } = response(provider)
  live.pushAudio(Buffer.alloc(2))
  live.endInput()
  assert.equal((await live.result).transcript, "Verified response.")
  assert.deepEqual(messages[1], {
    clientContent: { turns: [], turnComplete: true },
  })
  assert.ok(!JSON.stringify(emitted).includes("wrong native"))
})

test("context bounds preserve equal utterances and reject invalid context before I/O", async (t) => {
  const { provider, requests, messages } = await fixture(t)
  for (const context of [
    Array.from({ length: 101 }, () => ({ role: "user", content: "x" })),
    [{ role: "user", content: "🌲".repeat(64001) }],
    [{ role: "system", content: "x" }],
    [{ role: "user", content: "" }],
  ])
    assert.throws(() => response(provider, { context }), code("context_limit"))
  assert.equal(requests.length, 0)
  const repeated = [
    { role: "user", content: "same" },
    { role: "user", content: "same" },
  ]
  const { live } = response(provider, { context: repeated })
  live.pushAudio(Buffer.alloc(2))
  live.endInput()
  await live.result
  assert.deepEqual(
    messages[1].clientContent.turns,
    repeated.map(({ role, content }) => ({ role, parts: [{ text: content }] }))
  )
})

test("cumulative audio and Unicode transcript limits reject bounded individual provider messages", async (t) => {
  for (const kind of ["audio", "text"])
    await t.test(kind, async (t) => {
      const { provider } = await fixture(t, {
        message(data, socket) {
          if (data.setup) socket.send(JSON.stringify({ setupComplete: {} }))
          if (data.realtimeInput?.activityEnd) {
            if (kind === "text")
              socket.send(
                JSON.stringify({
                  serverContent: {
                    outputTranscription: { text: "🌲".repeat(64001) },
                  },
                })
              )
            else
              for (let i = 0; i < 22; i++)
                socket.send(
                  JSON.stringify({
                    serverContent: {
                      modelTurn: output("unused", 96000).serverContent
                        .modelTurn,
                    },
                  })
                )
          }
        },
      })
      const { live } = response(provider)
      live.pushAudio(Buffer.alloc(2))
      live.endInput()
      await assert.rejects(live.result, code("output_limit"))
    })
})

test("Live malformed/unsupported/nonfinal output fails without exposing raw contents", async (t) => {
  const cases = [
    { label: "bad UTF8", value: Buffer.from([0xff]) },
    { label: "bad JSON", value: "raw sensitive provider exception" },
    {
      label: "provider error",
      value: { error: { message: "raw exception contains secret" } },
    },
    { label: "tool", value: { toolCall: { functionCalls: [] } } },
    {
      label: "unsupported rate",
      value: {
        serverContent: {
          modelTurn: {
            parts: [
              {
                inlineData: { mimeType: "audio/pcm;rate=48000", data: "AAA=" },
              },
            ],
          },
        },
      },
    },
    {
      label: "invalid base64",
      value: {
        serverContent: {
          modelTurn: {
            parts: [
              { inlineData: { mimeType: "audio/pcm;rate=24000", data: "???" } },
            ],
          },
        },
      },
    },
    {
      label: "no generationComplete",
      value: { serverContent: { turnComplete: true } },
    },
    {
      label: "no audio",
      value: {
        serverContent: {
          outputTranscription: { text: "not heard" },
          generationComplete: true,
          turnComplete: true,
        },
      },
    },
    {
      label: "no text",
      value: {
        serverContent: {
          ...output().serverContent,
          outputTranscription: undefined,
        },
      },
    },
  ]
  for (const { label, value } of cases)
    await t.test(label, async (t) => {
      const { provider } = await fixture(t, {
        message(data, socket) {
          if (data.setup) socket.send(JSON.stringify({ setupComplete: {} }))
          if (data.realtimeInput?.activityEnd)
            socket.send(
              typeof value === "string" || Buffer.isBuffer(value)
                ? value
                : JSON.stringify(value)
            )
        },
      })
      const { live } = response(provider)
      live.pushAudio(Buffer.alloc(2))
      live.endInput()
      await assert.rejects(live.result, code("provider_error"))
    })
})

test("generation/turn boundary waits for supported final interaction status and rejects interrupted epochs", async (t) => {
  await t.test("explicit IN_PROGRESS remains nonfinal", async (t) => {
    let peer
    const { provider } = await fixture(t, {
      message(data, socket) {
        if (data.setup) socket.send(JSON.stringify({ setupComplete: {} }))
        if (data.realtimeInput?.activityEnd) {
          peer = socket
          socket.send(
            JSON.stringify({
              serverContent: {
                ...output().serverContent,
                interactionStatus: "IN_PROGRESS",
              },
            })
          )
        }
      },
    })
    const { live, emitted } = response(provider)
    live.pushAudio(Buffer.alloc(2))
    live.endInput()
    let done = false
    void live.result.then(() => {
      done = true
    })
    await waitFor(() => emitted.length === 3)
    assert.equal(done, false)
    peer.send(JSON.stringify({ serverContent: { interactionStatus: "IDLE" } }))
    assert.equal((await live.result).transcript, "Ready.")
  })
  await t.test("interruption wins over mixed final flags", async (t) => {
    const { provider } = await fixture(t, {
      message(data, socket) {
        if (data.setup) socket.send(JSON.stringify({ setupComplete: {} }))
        if (data.realtimeInput?.activityEnd)
          socket.send(
            JSON.stringify({
              serverContent: { ...output().serverContent, interrupted: true },
            })
          )
      },
    })
    const { live, emitted } = response(provider)
    live.pushAudio(Buffer.alloc(2))
    live.endInput()
    await assert.rejects(live.result, code("interrupted"))
    assert.deepEqual(emitted, [])
  })
})

test("setup, capture and response timeouts close sockets and callback failures fail safely", async (t) => {
  for (const stage of ["setup", "input", "response", "callback"])
    await t.test(stage, async (t) => {
      const { provider, sockets } = await fixture(t, {
        settings: {
          setupMs: stage === "setup" ? 40 : 80,
          inputMs: 100,
          responseMs: stage === "setup" ? 200 : 50,
        },
        message(data, socket) {
          if (data.setup && stage !== "setup")
            socket.send(JSON.stringify({ setupComplete: {} }))
          if (data.realtimeInput?.activityEnd && stage === "callback")
            socket.send(JSON.stringify(output()))
        },
      })
      const { live } = response(
        provider,
        stage === "callback"
          ? {
              onOutput() {
                throw new Error("raw private callback exception")
              },
            }
          : {}
      )
      live.pushAudio(Buffer.alloc(2))
      if (stage !== "input") live.endInput()
      await assert.rejects(
        live.result,
        code(stage === "callback" ? "provider_error" : "timeout")
      )
      await provider.close()
      await waitFor(() => sockets.size === 0)
    })
})

test("abort during setup/response and provider shutdown fence all late output", async (t) => {
  for (const stage of ["setup", "response", "shutdown"])
    await t.test(stage, async (t) => {
      let peer
      const { provider, sockets } = await fixture(t, {
        message(data, socket) {
          peer = socket
          if (data.setup && stage !== "setup")
            socket.send(JSON.stringify({ setupComplete: {} }))
        },
      })
      const { live, emitted, controller } = response(provider)
      live.pushAudio(Buffer.alloc(2))
      live.endInput()
      await waitFor(() => peer !== undefined)
      if (stage === "shutdown") await provider.close()
      else controller.abort()
      await assert.rejects(live.result, code("interrupted"))
      const count = emitted.length
      peer.send(JSON.stringify(output()))
      await live.close()
      assert.equal(emitted.length, count)
      assert.equal(sockets.size, 0)
    })
})

test("chunk/utterance limits and end phase guards never replay accepted input", async (t) => {
  const { provider, messages } = await fixture(t)
  const { live } = response(provider)
  assert.throws(
    () => live.pushAudio(Buffer.alloc(3202)),
    code("provider_error")
  )
  await assert.rejects(live.result, code("provider_error"))
  assert.ok(messages.length <= 1)
  const second = response(provider)
  for (let i = 0; i < 300; i++) second.live.pushAudio(Buffer.alloc(3200))
  assert.throws(
    () => second.live.pushAudio(Buffer.alloc(2)),
    code("output_limit")
  )
  await assert.rejects(second.live.result, code("output_limit"))
  const tiny = response(provider)
  for (let i = 0; i < 4096; i++) tiny.live.pushAudio(Buffer.alloc(2))
  assert.throws(
    () => tiny.live.pushAudio(Buffer.alloc(2)),
    code("output_limit")
  )
  await assert.rejects(tiny.live.result, code("output_limit"))
})
