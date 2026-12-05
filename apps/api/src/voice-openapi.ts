import type { openapi } from "./openapi.js"

const id = { type: "string", format: "uuid" }
const timestamp = { type: "string", format: "date-time" }
const ref = (name: string) => ({ $ref: "#/components/schemas/" + name })
const json = (schema: unknown) => ({ "application/json": { schema } })
const closed = (
  properties: Record<string, unknown>,
  required = Object.keys(properties)
) => ({ type: "object", additionalProperties: false, properties, required })
const parameters = ["id", "sessionId"].map((name) => ({
  name,
  in: "path",
  required: true,
  schema: id,
}))
const errors = Object.fromEntries(
  [400, 401, 404, 409, 413, 503].map((n) => [
    String(n),
    {
      description: "Safe validation, ownership or availability failure",
      content: json(ref("Error")),
    },
  ])
)
const operation = (
  operationId: string,
  schema: unknown,
  statuses: number[],
  body?: unknown
) => ({
  operationId,
  security: [{ ClerkBearer: [] }],
  ...(body === undefined
    ? {}
    : { requestBody: { required: true, content: json(body) } }),
  responses: {
    ...errors,
    ...Object.fromEntries(
      statuses.map((code) => [
        String(code),
        { description: "Durable owned voice state", content: json(schema) },
      ])
    ),
  },
})

/** Only called by an API instance that registered the actual voice routes. */
export function withVoiceOpenapi(base: typeof openapi) {
  return {
    ...base,
    info: {
      ...base.info,
      description:
        "Durable personal text conversations and authenticated Gemini voice audio sessions. Voice completion requires trusted transcription/provider finality and exact application playback acknowledgement.",
    },
    paths: {
      ...base.paths,
      "/v1/conversations/{id}/voice-sessions": {
        parameters: [parameters[0]],
        post: operation(
          "startVoiceSession",
          ref("VoiceSession"),
          [200, 201],
          closed({ clientRequestId: id })
        ),
      },
      "/v1/conversations/{id}/voice-sessions/{sessionId}": {
        parameters,
        get: operation("getVoiceSession", ref("VoiceSession"), [200]),
      },
      "/v1/conversations/{id}/voice-sessions/{sessionId}/audio-ticket": {
        parameters,
        post: operation(
          "createVoiceAudioTicket",
          ref("VoiceAudioTicket"),
          [201],
          closed({})
        ),
      },
      "/v1/conversations/{id}/voice-sessions/{sessionId}/end": {
        parameters,
        post: {
          ...operation("endVoiceSession", ref("VoiceSession"), [200, 202]),
          description:
            "Idempotent Stop; ending retains admission until actual owner cleanup or absolute expiry.",
        },
      },
      "/v1/voice/audio": {
        get: {
          operationId: "connectVoiceAudio",
          security: [],
          description:
            "Purpose-specific WebSocket upgrade with one-use opaque ticket and exact allowed Origin. Never send Clerk/provider credentials in the URL. Strict shared version1 controls and bounded binary PCM carry application activity identities.",
          parameters: [
            {
              name: "ticket",
              in: "query",
              required: true,
              schema: { type: "string", pattern: "^[A-Za-z0-9_-]{43}$" },
            },
          ],
          responses: {
            "101": { description: "Owned audio WebSocket established" },
            ...errors,
          },
        },
      },
    },
    components: {
      ...base.components,
      schemas: {
        ...base.components.schemas,
        VoiceSession: closed({
          sessionId: id,
          operationId: id,
          conversationId: id,
          status: {
            type: "string",
            enum: [
              "starting",
              "active",
              "ending",
              "ended",
              "failed",
              "interrupted",
            ],
          },
          joinExpiresAt: timestamp,
          expiresAt: timestamp,
          failureCode: {
            type: ["string", "null"],
            enum: [
              null,
              "provider_unavailable",
              "provider_error",
              "timeout",
              "context_limit",
              "output_limit",
              "interrupted",
              "expired",
            ],
          },
        }),
        VoiceAudioTicket: closed({
          ticket: { type: "string", pattern: "^[A-Za-z0-9_-]{43}$" },
          url: { type: "string", format: "uri" },
          expiresAt: timestamp,
        }),
      },
    },
  }
}
