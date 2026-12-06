import assert from "node:assert/strict"
import { test } from "node:test"
import {
  pcm16,
  speechDetector,
  type SpeechEvent,
} from "../modules/workspace/voice/input"

const frame = (amplitude: number) =>
  Float32Array.from({ length: 1600 }, (_, i) => amplitude * Math.sin(i * 0.2))

test("PCM encoding requires one actual-rate chunk and emits clamped signed little-endian samples", () => {
  const samples = new Float32Array(1600)
  samples.set([-2, -0.5, 0, 0.5, 2])
  const pcm = pcm16(samples),
    view = new DataView(pcm.buffer)
  assert.deepEqual(
    Array.from({ length: 5 }, (_, i) => view.getInt16(i * 2, true)),
    [-32768, -16384, 0, 16384, 32767]
  )
  assert.equal(pcm.byteLength, 3200)
  assert.throws(() => pcm16(new Float32Array(4800)))
  samples[0] = Number.NaN
  assert.throws(() => pcm16(samples))
})

test("continuous VAD retains pre-speech samples, tolerates short silence and preserves repeated equal utterances", () => {
  const events: SpeechEvent[] = [],
    detector = speechDetector((e) => events.push(e))
  for (let i = 0; i < 5; i++) detector.push(frame(0.005))
  assert.equal(events.length, 0)
  for (let utterance = 0; utterance < 2; utterance++) {
    detector.push(frame(0.12))
    assert.equal(events.filter((e) => e.type === "start").length, utterance)
    detector.push(frame(0.12))
    for (let i = 0; i < 3; i++) detector.push(frame(0))
    detector.push(frame(0.12))
    assert.equal(events.filter((e) => e.type === "end").length, utterance)
    for (let i = 0; i < 8; i++) detector.push(frame(0))
  }
  assert.equal(events.filter((e) => e.type === "start").length, 2)
  assert.equal(events.filter((e) => e.type === "end").length, 2)
  const firstAudio = events.find((e) => e.type === "audio")
  assert.equal(firstAudio?.type, "audio")
  if (firstAudio?.type === "audio")
    assert.deepEqual(firstAudio.pcm, pcm16(frame(0.005)))
})

test("input never exceeds thirty seconds, and reset discards all prior speech/pre-roll", () => {
  const events: SpeechEvent[] = [],
    detector = speechDetector((e) => events.push(e))
  for (let i = 0; i < 301; i++) detector.push(frame(0.2))
  assert.equal(events.filter((e) => e.type === "limit").length, 1)
  assert.equal(
    events.reduce((n, e) => n + (e.type === "audio" ? e.pcm.byteLength : 0), 0),
    960000
  )
  detector.reset()
  events.length = 0
  for (let i = 0; i < 10; i++) detector.push(frame(0))
  assert.equal(events.length, 0)
})
