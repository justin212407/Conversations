import assert from "node:assert/strict"
import { test } from "node:test"
import { loadVoiceConfig } from "../src/voice-config.js"

test("voice configuration is optional, private and requires an exact secure public audio endpoint", () => {
  assert.equal(loadVoiceConfig({ NODE_ENV: "production" }), undefined)
  assert.equal(
    loadVoiceConfig({ NODE_ENV: "test", GOOGLE_GENERATIVE_AI_API_KEY: "" }),
    undefined
  )
  const local = loadVoiceConfig({
    NODE_ENV: "test",
    GOOGLE_GENERATIVE_AI_API_KEY: "synthetic-private-key",
  })
  assert.equal(local?.publicUrl, "ws://localhost:4300/v1/voice/audio")
  assert.deepEqual(Object.keys(local!).sort(), [
    "accessCheckMs",
    "heartbeatMs",
    "publicUrl",
    "redisPrefix",
  ])
  assert.equal(
    loadVoiceConfig({
      NODE_ENV: "production",
      VOICE_PUBLIC_URL: "wss://voice.example.invalid/v1/voice/audio",
    })?.publicUrl,
    "wss://voice.example.invalid/v1/voice/audio"
  )
  for (const url of [
    "",
    "ws://voice.example.invalid/v1/voice/audio",
    "https://voice.example.invalid/v1/voice/audio",
    "wss:voice.example.invalid/v1/voice/audio",
    "wss://user:PRIVATE_KEY@voice.example.invalid/v1/voice/audio",
    "wss://voice.example.invalid/v1/voice/audio?",
    "wss://voice.example.invalid/v1/voice/audio#",
    "wss://voice.example.invalid/other",
    " wss://voice.example.invalid/v1/voice/audio",
    "wss://voice.example.invalid:/v1/voice/audio",
  ])
    assert.throws(
      () => loadVoiceConfig({ NODE_ENV: "production", VOICE_PUBLIC_URL: url }),
      (error) => {
        assert.equal(error.message, "Invalid voice service configuration")
        assert.ok(!error.message.includes("PRIVATE_KEY"))
        return true
      }
    )
  assert.throws(() =>
    loadVoiceConfig({
      NODE_ENV: "test",
      VOICE_PUBLIC_URL: "ws://remote.example.invalid/v1/voice/audio",
    })
  )
  for (const field of ["VOICE_ACCESS_CHECK_MS", "VOICE_HEARTBEAT_MS"])
    for (const value of ["0", "NaN", "100000", "1.5"])
      assert.throws(() =>
        loadVoiceConfig({
          NODE_ENV: "test",
          VOICE_PUBLIC_URL: local!.publicUrl,
          [field]: value,
        })
      )
})
