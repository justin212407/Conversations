import {
  ConversationStore,
  DomainError,
  InvalidInput,
  type Conversation,
  type Message,
} from "@conversations/database"
import {
  createHealthServer,
  serviceDiagnostics,
  requestCorrelation,
  operationalPath,
  type Diagnostics,
  type Resources,
  type ServiceConfig,
} from "@conversations/service-runtime"
import {
  authenticateBearer,
  AuthenticationError,
  AuthenticationUnavailable,
  type AuthConfig,
} from "./auth.js"
import { object, pageQuery, text, uuid } from "./validation.js"
import { openapi } from "./openapi.js"
import cors from "@fastify/cors"
import type { RealtimeApi } from "./realtime.js"
import { VoiceUnavailable, type VoiceRelay } from "./voice.js"
import { withVoiceOpenapi } from "./voice-openapi.js"
import { type GenerationFailure } from "@conversations/shared"

function conversationProjection(conversation: Conversation) {
  return {
    id: conversation.id,
    title: conversation.title,
    status: conversation.status,
    createdAt: conversation.createdAt.toISOString(),
    updatedAt: conversation.updatedAt.toISOString(),
  }
}
function messageProjection(
  message: Message & {
    operationId?: string | null
    failureCode?: GenerationFailure | null
  }
) {
  return {
    id: message.id,
    conversationId: message.conversationId,
    sequence: message.sequence,
    role: message.role,
    modality: message.modality,
    content: message.content,
    state: message.state,
    createdAt: message.createdAt.toISOString(),
    updatedAt: message.updatedAt.toISOString(),
    operationId: message.operationId ?? null,
    failureCode: message.failureCode ?? null,
  }
}
export function createApi(
  config: ServiceConfig,
  resources: Resources,
  store: ConversationStore,
  auth: AuthConfig | undefined,
  logStream?: { write: (message: string) => void },
  realtime?: RealtimeApi,
  diagnostics?: Diagnostics,
  voice?: VoiceRelay
): ReturnType<typeof createHealthServer> {
  const ownedResources = voice
    ? {
        ...resources,
        async stopIntake() {
          voice.stop()
          await resources.stopIntake?.()
        },
        async close() {
          try {
            await voice.close()
          } finally {
            await resources.close()
          }
        },
      }
    : resources
  const app = createHealthServer(
    config,
    ownedResources,
    logStream,
    diagnostics,
    {
      customErrorHandler: true,
    }
  )
  // CORS sends its own plain-text error for malformed preflights. Validate
  // before that hook so these failures use the same safe JSON envelope.
  app.addHook("onRequest", async (request) => {
    if (
      request.method === "OPTIONS" &&
      (!request.headers.origin ||
        !request.headers["access-control-request-method"])
    )
      throw new InvalidInput()
  })
  app.register(cors, {
    origin: auth?.authorizedParties ?? [],
    methods: ["GET", "HEAD", "POST", "PATCH", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type"],
    exposedHeaders: ["Location"],
    credentials: false,
    strictPreflight: true,
    logLevel: "silent",
  })
  app.setErrorHandler((error, request, reply) => {
    let status = 503,
      code = "DEPENDENCY_UNAVAILABLE",
      message = "Service temporarily unavailable"
    const frameworkCode =
      error &&
      typeof error === "object" &&
      "code" in error &&
      typeof error.code === "string"
        ? error.code
        : ""
    if (error instanceof VoiceUnavailable) {
      code = "VOICE_UNAVAILABLE"
      message = "Voice temporarily unavailable"
    } else if (error instanceof DomainError) {
      status = error.statusCode
      code = error.code
      message = error.message
    } else if (error instanceof AuthenticationError) {
      status = 401
      code = "UNAUTHORIZED"
      message = "Authentication required"
      reply.header("www-authenticate", "Bearer")
    } else if (error instanceof AuthenticationUnavailable) {
      code = "AUTH_UNAVAILABLE"
      message = "Authentication unavailable"
    } else if (frameworkCode === "FST_ERR_CTP_BODY_TOO_LARGE") {
      status = 413
      code = "INPUT_LIMIT_EXCEEDED"
      message = "Input exceeds the configured limit"
    } else if (
      [
        "FST_ERR_CTP_INVALID_JSON_BODY",
        "FST_ERR_CTP_EMPTY_JSON_BODY",
        "FST_ERR_CTP_INVALID_MEDIA_TYPE",
      ].includes(frameworkCode)
    ) {
      status = 400
      code = "INVALID_INPUT"
      message = "Invalid request"
    }
    return reply
      .code(status)
      .send({ error: { code, message }, requestId: request.id })
  })
  app.get("/openapi.json", async () => {
    const document = voice ? withVoiceOpenapi(openapi) : openapi
    if (config.PUBLIC_PORT !== undefined)
      return {
        ...document,
        paths: Object.fromEntries(
          Object.entries(document.paths).filter(
            ([path]) => !operationalPath(path)
          )
        ),
        components: {
          ...document.components,
          securitySchemes: {
            ClerkBearer: document.components.securitySchemes.ClerkBearer,
          },
        },
      }
    if (!serviceDiagnostics(app).metricsToken) return document
    return {
      ...document,
      paths: {
        ...document.paths,
        "/metrics": {
          get: {
            summary: "Protected operational Prometheus scrape",
            security: [{ MetricsBearer: [] }],
            responses: {
              "200": {
                description: "Bounded process metrics",
                content: {
                  "text/plain": {
                    schema: { type: "string" },
                    example:
                      'conversations_active_connections{service="api"} 0\n',
                  },
                },
              },
              "401": {
                description: "Missing or invalid operational credential",
              },
            },
          },
        },
      },
      components: {
        ...document.components,
        securitySchemes: {
          ...document.components.securitySchemes,
          MetricsBearer: { type: "http", scheme: "bearer" },
        },
      },
    }
  })
  for (const action of ["redeem", "check", "release"] as const)
    app.post("/internal/realtime/" + action, async (request) => {
      if (!realtime) throw new AuthenticationUnavailable()
      realtime.authorizeInternal(request.headers.authorization)
      object(request.query, [])
      const body = object(
        request.body,
        action === "redeem" ? ["ticket", "origin"] : ["connectionId"]
      )
      if (action === "redeem") return realtime.redeem(body.ticket, body.origin)
      const id = uuid(body.connectionId)
      if (action === "check") return realtime.check(id)
      await realtime.release(id)
      return { released: true }
    })
  app.register(async (user) => {
    const accounts = new WeakMap<
      object,
      Awaited<ReturnType<ConversationStore["provisionAccount"]>>
    >()
    user.addHook("onRequest", async (request, reply) => {
      reply.header("cache-control", "no-store")
      const subject = await authenticateBearer(
        request.headers.authorization,
        auth
      )
      accounts.set(request, await store.provisionAccount(subject))
    })
    const authenticatedAccount = (request: object) => {
      const account = accounts.get(request)
      if (!account) throw new AuthenticationError()
      return account
    }
    const accountId = (request: object) => authenticatedAccount(request).id
    if (voice) {
      const scope = (value: unknown) => {
        const params = object(value, ["id", "sessionId"])
        return [uuid(params.id), uuid(params.sessionId)] as const
      }
      user.post(
        "/v1/conversations/:id/voice-sessions",
        async (request, reply) => {
          object(request.query, [])
          const id = uuid(object(request.params, ["id"]).id)
          const body = object(request.body, ["clientRequestId"])
          const admitted = await serviceDiagnostics(app).run(
            "voice.admit",
            {
              requestId: request.id,
              conversationId: id,
            },
            async (span) => {
              const result = await voice.start(
                accountId(request),
                id,
                uuid(body.clientRequestId),
                span.correlation(request.id)
              )
              span.add({ operationId: result.session.operationId })
              return result
            },
            requestCorrelation(request)
          )
          return reply
            .code(admitted.replayed ? 200 : 201)
            .send(admitted.session)
        }
      )
      user.get(
        "/v1/conversations/:id/voice-sessions/:sessionId",
        async (request) => {
          object(request.query, [])
          return voice.status(accountId(request), ...scope(request.params))
        }
      )
      user.post(
        "/v1/conversations/:id/voice-sessions/:sessionId/audio-ticket",
        async (request, reply) => {
          object(request.query, [])
          object(request.body, [])
          return reply
            .code(201)
            .send(
              await voice.issueTicket(
                authenticatedAccount(request),
                ...scope(request.params),
                request.headers.origin,
                request.headers.authorization,
                requestCorrelation(request)
              )
            )
        }
      )
      user.post(
        "/v1/conversations/:id/voice-sessions/:sessionId/end",
        async (request, reply) => {
          object(request.query, [])
          object(request.body ?? {}, [])
          const session = await voice.end(
            accountId(request),
            ...scope(request.params),
            requestCorrelation(request)
          )
          return reply
            .code(session.status === "ending" ? 202 : 200)
            .send(session)
        }
      )
    }
    user.post("/v1/realtime-tickets", async (request, reply) => {
      object(request.query, [])
      const body = object(request.body, ["conversationId"])
      if (!realtime) throw new AuthenticationUnavailable()
      return reply
        .code(201)
        .send(
          await realtime.issue(
            accountId(request),
            uuid(body.conversationId),
            request.headers.origin,
            request.headers.authorization
          )
        )
    })
    user.get("/v1/conversations/:id/snapshot", async (request) => {
      const params = object(request.params, ["id"]),
        query = object(request.query, ["limit"])
      const options = pageQuery(query)
      const snapshot = await store.history.snapshot(
        accountId(request),
        uuid(params.id),
        options
      )
      return {
        ...snapshot,
        conversation: conversationProjection(snapshot.conversation),
        messages: {
          ...snapshot.messages,
          items: snapshot.messages.items.map(messageProjection),
        },
      }
    })
    user.get("/v1/me", async (request) => {
      const account = accounts.get(request)
      if (!account) throw new AuthenticationError()
      return {
        id: account.id,
        createdAt: account.createdAt.toISOString(),
        updatedAt: account.updatedAt.toISOString(),
      }
    })
    user.post("/v1/conversations", async (request, reply) => {
      object(request.query, [])
      const body = object(request.body === undefined ? {} : request.body, [
        "title",
      ])
      const conversation = await store.createConversation(
        accountId(request),
        body.title === undefined ? undefined : text(body.title, 120),
        requestCorrelation(request)
      )
      return reply
        .code(201)
        .header("location", `/v1/conversations/${conversation.id}`)
        .send(conversationProjection(conversation))
    })
    user.get("/v1/conversations", async (request) => {
      const page = await store.history.conversations(
        accountId(request),
        pageQuery(request.query, true)
      )
      return {
        items: page.items.map(conversationProjection),
        nextCursor: page.nextCursor,
      }
    })
    user.get("/v1/conversations/:id", async (request) => {
      object(request.query, [])
      const id = uuid(object(request.params, ["id"]).id)
      const conversation = await store.getConversation(accountId(request), id)
      return {
        ...conversationProjection(conversation),
        activeOperation: await store.commands.activeOperation(
          accountId(request),
          id
        ),
      }
    })
    user.patch("/v1/conversations/:id", async (request) => {
      object(request.query, [])
      const id = uuid(object(request.params, ["id"]).id)
      const body = object(request.body, ["title", "status"])
      if (
        !Object.keys(body).length ||
        (body.status !== undefined &&
          body.status !== "active" &&
          body.status !== "archived")
      )
        throw new InvalidInput()
      return conversationProjection(
        await store.updateConversation(
          accountId(request),
          id,
          {
            title: body.title === undefined ? undefined : text(body.title, 120),
            status: body.status as "active" | "archived" | undefined,
          },
          requestCorrelation(request)
        )
      )
    })
    user.delete("/v1/conversations/:id", async (request, reply) => {
      object(request.query, [])
      if (request.body !== undefined) throw new InvalidInput()
      const id = uuid(object(request.params, ["id"]).id)
      await store.updateConversation(
        accountId(request),
        id,
        {
          status: "deleted",
        },
        requestCorrelation(request)
      )
      return reply.code(204).send()
    })
    user.get("/v1/conversations/:id/messages", async (request) => {
      const id = uuid(object(request.params, ["id"]).id)
      const page = await store.history.messages(
        accountId(request),
        id,
        pageQuery(request.query)
      )
      return {
        items: page.items.map(messageProjection),
        nextCursor: page.nextCursor,
      }
    })
    user.post("/v1/conversations/:id/messages", async (request, reply) => {
      object(request.query, [])
      const id = uuid(object(request.params, ["id"]).id)
      const body = object(request.body, ["clientRequestId", "content"])
      return reply.code(202).send(
        await serviceDiagnostics(app).run(
          "command.admit",
          { requestId: request.id, conversationId: id },
          async (span) => {
            const admitted = await store.commands.submitText(
              accountId(request),
              id,
              uuid(body.clientRequestId),
              text(body.content, 16000),
              span.correlation(request.id)
            )
            span.add({
              operationId: admitted.operationId,
              messageId: admitted.assistantMessageId ?? undefined,
            })
            return admitted
          },
          requestCorrelation(request)
        )
      )
    })
    user.post(
      "/v1/conversations/:id/operations/:operationId/retry",
      async (request, reply) => {
        object(request.query, [])
        const params = object(request.params, ["id", "operationId"])
        const body = object(request.body, ["clientRequestId"])
        return reply.code(202).send(
          await serviceDiagnostics(app).run(
            "command.admit",
            { requestId: request.id, conversationId: uuid(params.id) },
            async (span) => {
              const admitted = await store.commands.retry(
                accountId(request),
                uuid(params.id),
                uuid(params.operationId),
                uuid(body.clientRequestId),
                span.correlation(request.id)
              )
              span.add({
                operationId: admitted.operationId,
                messageId: admitted.assistantMessageId ?? undefined,
              })
              return admitted
            },
            requestCorrelation(request)
          )
        )
      }
    )
  })
  voice?.bind(app.server)
  return app
}
