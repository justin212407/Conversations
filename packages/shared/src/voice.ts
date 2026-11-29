import { z } from "zod"
import {
  uuidSchema,
  integerSchema,
  utcTimestampSchema,
  generationFailureSchema,
} from "./validation.js"

export const VOICE_LIMITS = Object.freeze({
  serverSessions: 20,
  joinMs: 30_000,
  sessionMs: 300_000,
  activityMs: 30_000,
  inputSampleRate: 16_000,
  outputSampleRate: 24_000,
  inputFrameBytes: 3_200,
  outputFrameBytes: 4_800,
  activityBytes: 960_000,
  frameHeaderBytes: 20,
  bufferBytes: 2 * 1024 * 1024,
  clientControlBytes: 1024,
  serverControlBytes: 512 * 1024,
  setupMs: 15_000,
  transcriptionMs: 15_000,
  responseMs: 45_000,
  playbackAckMs: 45_000,
  playbackQueueMs: 30_000,
})
export const voiceFailureSchema = generationFailureSchema
export const voiceSessionStatusSchema = z.enum([
  "starting",
  "active",
  "ending",
  "ended",
  "failed",
  "interrupted",
])
export const voiceSessionSchema = z
  .object({
    sessionId: uuidSchema,
    operationId: uuidSchema,
    conversationId: uuidSchema,
    status: voiceSessionStatusSchema,
    joinExpiresAt: utcTimestampSchema,
    expiresAt: utcTimestampSchema,
    failureCode: voiceFailureSchema.nullable(),
  })
  .strict()
export type VoiceSession = z.infer<typeof voiceSessionSchema>
export const voiceActivitySchema = z
  .object({
    activityId: uuidSchema,
    clientRequestId: uuidSchema,
    receiptId: uuidSchema,
    ordinal: integerSchema.positive(),
    userMessageId: uuidSchema,
    assistantMessageId: uuidSchema,
    status: z.enum([
      "receiving",
      "processing",
      "completed",
      "failed",
      "interrupted",
    ]),
  })
  .strict()
export type VoiceActivity = z.infer<typeof voiceActivitySchema>
const version = { version: z.literal(1) }
const frameNumber = integerSchema
  .positive()
  .refine((value) => value <= 0xffffffff)
export const voiceClientControlSchema = z.discriminatedUnion("type", [
  z
    .object({
      ...version,
      type: z.literal("activity.start"),
      clientRequestId: uuidSchema,
    })
    .strict(),
  z
    .object({
      ...version,
      type: z.literal("activity.end"),
      activityId: uuidSchema,
    })
    .strict(),
  z
    .object({
      ...version,
      type: z.literal("playback.finished"),
      sessionId: uuidSchema,
      activityId: uuidSchema,
      lastFrame: frameNumber,
    })
    .strict(),
  z.object({ ...version, type: z.literal("session.stop") }).strict(),
])
export type VoiceClientControl = z.infer<typeof voiceClientControlSchema>
export const voiceServerControlSchema = z.discriminatedUnion("type", [
  z
    .object({
      ...version,
      type: z.literal("session.ready"),
      session: voiceSessionSchema,
    })
    .strict(),
  z
    .object({
      ...version,
      type: z.literal("session.state"),
      session: voiceSessionSchema,
    })
    .strict(),
  z
    .object({
      ...version,
      type: z.literal("activity.registered"),
      activity: voiceActivitySchema,
    })
    .strict(),
  z
    .object({
      ...version,
      type: z.literal("activity.state"),
      activity: voiceActivitySchema,
      state: z.enum(["listening", "transcribing", "speaking", "ending"]),
    })
    .strict(),
  z
    .object({
      ...version,
      type: z.literal("output.caption"),
      activityId: uuidSchema,
      content: z
        .string()
        .max(128000)
        .refine((value) => [...value].length <= 64000),
    })
    .strict(),
  z
    .object({
      ...version,
      type: z.literal("response.end"),
      activityId: uuidSchema,
      lastFrame: frameNumber,
    })
    .strict(),
  z
    .object({
      ...version,
      type: z.literal("session.failure"),
      failureCode: voiceFailureSchema,
    })
    .strict(),
])
export type VoiceServerControl = z.infer<typeof voiceServerControlSchema>

export interface VoiceFrame {
  activityId: string
  sequence: number
  pcm: Uint8Array
}
/** Browser-safe framing. Callers own stream ordering and activity authorization. */
export function encodeVoiceFrame(
  frame: VoiceFrame,
  direction: "input" | "output"
): Uint8Array {
  const parsed = uuidSchema.safeParse(frame.activityId)
  if (
    !parsed.success ||
    !frameNumber.safeParse(frame.sequence).success ||
    !(frame.pcm instanceof Uint8Array) ||
    !frame.pcm.byteLength ||
    frame.pcm.byteLength % 2 ||
    frame.pcm.byteLength >
      (direction === "input"
        ? VOICE_LIMITS.inputFrameBytes
        : VOICE_LIMITS.outputFrameBytes)
  )
    throw new Error("Invalid voice frame")
  const result = new Uint8Array(
    VOICE_LIMITS.frameHeaderBytes + frame.pcm.byteLength
  )
  const hex = frame.activityId.replaceAll("-", "")
  for (let i = 0; i < 16; i++)
    result[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  new DataView(result.buffer).setUint32(16, frame.sequence, false)
  result.set(frame.pcm, VOICE_LIMITS.frameHeaderBytes)
  return result
}
export function decodeVoiceFrame(
  bytes: Uint8Array,
  direction: "input" | "output"
): VoiceFrame {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength <= VOICE_LIMITS.frameHeaderBytes ||
    bytes.byteLength >
      VOICE_LIMITS.frameHeaderBytes +
        (direction === "input"
          ? VOICE_LIMITS.inputFrameBytes
          : VOICE_LIMITS.outputFrameBytes) ||
    bytes.byteLength % 2
  )
    throw new Error("Invalid voice frame")
  const hex = Array.from(bytes.subarray(0, 16), (value) =>
    value.toString(16).padStart(2, "0")
  ).join("")
  const activityId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  const sequence = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength
  ).getUint32(16, false)
  if (!sequence) throw new Error("Invalid voice frame")
  return {
    activityId,
    sequence,
    pcm: bytes.slice(VOICE_LIMITS.frameHeaderBytes),
  }
}
