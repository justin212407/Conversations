import assert from "node:assert/strict"
import { test } from "node:test"
import {
  VOICE_LIMITS,
  encodeVoiceFrame,
  decodeVoiceFrame,
  voiceClientControlSchema,
  voiceServerControlSchema,
  voiceSessionSchema,
  operationAdmissionSchema,
  domainEventSchema,
} from "../dist/index.js"
const id = "12345678-1234-0234-0234-123456789ABC"
const lower = id.toLowerCase()
const utc = "2026-11-28T12:00:00Z"
test("voice frames round-trip exact UUID/sequence/PCM through offset arrays with independent directional bounds", () => {
  for (const direction of ["input", "output"]) {
    const maximum =
      direction === "input"
        ? VOICE_LIMITS.inputFrameBytes
        : VOICE_LIMITS.outputFrameBytes
    const pcm = new Uint8Array(maximum)
    pcm[0] = 1
    pcm[maximum - 1] = 127
    const encoded = encodeVoiceFrame(
      { activityId: id, sequence: 0xffffffff, pcm },
      direction
    )
    const offset = new Uint8Array(encoded.byteLength + 7)
    offset.set(encoded, 3)
    const decoded = decodeVoiceFrame(
      offset.subarray(3, 3 + encoded.byteLength),
      direction
    )
    assert.equal(decoded.activityId, lower)
    assert.equal(decoded.sequence, 0xffffffff)
    assert.deepEqual(decoded.pcm, pcm)
    for (const bytes of [
      new Uint8Array(),
      new Uint8Array(20),
      new Uint8Array(21),
      new Uint8Array(maximum + 22),
    ])
      assert.throws(
        () => decodeVoiceFrame(bytes, direction),
        /Invalid voice frame/
      )
    for (const bad of [
      { sequence: 0 },
      { sequence: 1.5 },
      { activityId: "bad" },
      { pcm: new Uint8Array(1) },
      { pcm: new Uint8Array(maximum + 2) },
    ])
      assert.throws(
        () =>
          encodeVoiceFrame(
            { activityId: id, sequence: 1, pcm: new Uint8Array(2), ...bad },
            direction
          ),
        /Invalid voice frame/
      )
  }
  const out = encodeVoiceFrame(
    { activityId: id, sequence: 1, pcm: new Uint8Array(4800) },
    "output"
  )
  assert.throws(() => decodeVoiceFrame(out, "input"), /Invalid voice frame/)
})
test("voice controls allow identity-only acknowledgement and reject transcript/client capability injection", () => {
  for (const value of [
    { version: 1, type: "activity.start", clientRequestId: id },
    { version: 1, type: "activity.end", activityId: id },
    {
      version: 1,
      type: "playback.finished",
      sessionId: id,
      activityId: id,
      lastFrame: 1,
    },
    { version: 1, type: "session.stop" },
  ]) {
    assert.deepEqual(voiceClientControlSchema.parse(value), value)
    assert.equal(
      voiceClientControlSchema.safeParse({
        ...value,
        content: "Untrusted final",
      }).success,
      false
    )
    assert.equal(
      voiceClientControlSchema.safeParse({ ...value, accountId: id }).success,
      false
    )
  }
  assert.equal(
    voiceClientControlSchema.safeParse({
      version: 1,
      type: "playback.finished",
      sessionId: id,
      activityId: id,
      lastFrame: 0,
    }).success,
    false
  )
  const caption = {
    version: 1,
    type: "output.caption",
    activityId: id,
    content: "😀".repeat(64000),
  }
  assert.equal(voiceServerControlSchema.safeParse(caption).success, true)
  assert.equal(
    voiceServerControlSchema.safeParse({
      ...caption,
      content: caption.content + "a",
    }).success,
    false
  )
})
test("text admission remains strict-compatible and voice sessions/events expose no owner capability", () => {
  const operation = {
    operationId: id,
    conversationId: id,
    userMessageId: null,
    assistantMessageId: null,
    status: "pending",
    expiresAt: utc,
  }
  assert.deepEqual(operationAdmissionSchema.parse(operation), operation)
  assert.equal(
    operationAdmissionSchema.safeParse({ ...operation, kind: "voice" }).success,
    true
  )
  assert.equal(
    operationAdmissionSchema.safeParse({ ...operation, kind: "unknown" })
      .success,
    false
  )
  const session = {
    sessionId: id,
    operationId: id,
    conversationId: id,
    status: "starting",
    joinExpiresAt: utc,
    expiresAt: utc,
    failureCode: null,
  }
  assert.equal(
    voiceSessionSchema.safeParse({ ...session, ownerToken: id }).success,
    false
  )
  const event = {
    version: 1,
    eventId: id,
    conversationId: id,
    sequence: 1,
    occurredAt: utc,
    type: "voice.session.updated",
    payload: { session },
  }
  assert.equal(domainEventSchema.safeParse(event).success, true)
  assert.equal(
    domainEventSchema.safeParse({
      ...event,
      conversationId: "00000000-0000-0000-0000-000000000000",
    }).success,
    false
  )
})
