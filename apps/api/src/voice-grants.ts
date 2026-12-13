import { createHash, randomBytes } from "node:crypto"
import type { Redis } from "ioredis"
import type { ConversationStore } from "@conversations/database"
import type { VoiceConfig } from "@conversations/service-runtime"
import {
  VOICE_LIMITS,
  uuidSchema,
  voiceSessionSchema,
  requestCorrelationSchema,
  type RequestCorrelation,
} from "@conversations/shared"
import {
  authenticateSession,
  AuthenticationError,
  type AuthConfig,
} from "./auth.js"

export interface VoiceGrant {
  accountId: string
  conversationId: string
  sessionId: string
  origin: string
  authorization: string
  expiresAt: number
  ticketExpiresAt: number
  correlation?: RequestCorrelation
}
function diagnosticContext(value: unknown): RequestCorrelation | undefined {
  const parsed = requestCorrelationSchema.safeParse(value)
  if (!parsed.success || !uuidSchema.safeParse(parsed.data.requestId).success)
    return undefined
  return {
    requestId: parsed.data.requestId,
    ...(parsed.data.traceparent
      ? { traceparent: parsed.data.traceparent }
      : {}),
  }
}

export function createVoiceGrants(options: {
  redis: Redis
  store: ConversationStore
  auth: AuthConfig | undefined
  config: VoiceConfig
}) {
  const authority = (ticket: string, grant: VoiceGrant) => ({
    ticketHash: createHash("sha256").update(ticket).digest("hex"),
    purpose: "audio" as const,
    accountId: grant.accountId,
    conversationId: grant.conversationId,
    origin: grant.origin,
    voiceSessionId: grant.sessionId,
    ticketExpiresAt: new Date(grant.ticketExpiresAt),
    expiresAt: new Date(grant.expiresAt),
  })
  const key = (ticket: string) =>
    options.config.redisPrefix +
    ":audio-ticket:" +
    createHash("sha256").update(ticket).digest("hex")
  const originAllowed = (origin: unknown): origin is string =>
    typeof origin === "string" &&
    !!options.auth?.authorizedParties.includes(origin)
  async function check(grant: VoiceGrant) {
    const verified = await authenticateSession(
      grant.authorization,
      options.auth
    )
    if (
      grant.expiresAt <= Date.now() ||
      verified.expiresAt < grant.expiresAt ||
      !originAllowed(grant.origin)
    )
      throw new AuthenticationError()
    const account = await options.store.provisionAccount(verified.subject)
    if (account.id !== grant.accountId) throw new AuthenticationError()
    await options.redis.ping()
    const session = await options.store.voice.get(
      grant.accountId,
      grant.conversationId,
      grant.sessionId
    )
    if (Date.parse(session.expiresAt) < grant.expiresAt)
      throw new AuthenticationError()
    return session
  }
  return {
    check,
    async issue(
      accountId: string,
      conversationId: string,
      sessionId: string,
      origin: string | undefined,
      authorization: string | undefined,
      correlation?: RequestCorrelation
    ) {
      if (!originAllowed(origin)) throw new AuthenticationError()
      const verified = await authenticateSession(authorization, options.auth)
      const account = await options.store.provisionAccount(verified.subject)
      if (account.id !== accountId) throw new AuthenticationError()
      const session = await options.store.voice.get(
        accountId,
        conversationId,
        sessionId
      )
      const expiresAt = Math.min(
        verified.expiresAt,
        Date.parse(session.expiresAt)
      )
      const ticketExpiresAt = Math.min(
        Date.now() + VOICE_LIMITS.joinMs,
        Date.parse(session.joinExpiresAt),
        expiresAt
      )
      if (session.status !== "starting" || ticketExpiresAt <= Date.now())
        throw new AuthenticationError()
      const ticket = randomBytes(32).toString("base64url")
      const context = diagnosticContext(correlation)
      const grant: VoiceGrant = {
        accountId: account.id,
        conversationId: session.conversationId,
        sessionId: session.sessionId,
        origin,
        authorization: authorization!,
        expiresAt,
        ticketExpiresAt,
        ...(context ? { correlation: context } : {}),
      }
      await options.store.transport.issue(authority(ticket, grant))
      const stored = await options.redis.set(
        key(ticket),
        JSON.stringify(grant),
        "PXAT",
        ticketExpiresAt,
        "NX"
      )
      if (stored !== "OK") throw new AuthenticationError()
      const url = new URL(options.config.publicUrl)
      url.searchParams.set("ticket", ticket)
      return {
        ticket,
        url: url.href,
        expiresAt: new Date(ticketExpiresAt).toISOString(),
      }
    },
    async redeem(
      ticket: string,
      origin: string | undefined
    ): Promise<VoiceGrant> {
      if (!/^[A-Za-z0-9_-]{43}$/.test(ticket) || !originAllowed(origin))
        throw new AuthenticationError()
      const encoded = await options.redis.getdel(key(ticket))
      let grant: VoiceGrant
      try {
        const value = JSON.parse(encoded ?? "null")
        if (
          !value ||
          Object.keys(value)
            .filter((key) => key !== "correlation")
            .sort()
            .join() !==
            "accountId,authorization,conversationId,expiresAt,origin,sessionId,ticketExpiresAt" ||
          ![value.accountId, value.conversationId, value.sessionId].every(
            (id) => uuidSchema.safeParse(id).success
          ) ||
          typeof value.authorization !== "string" ||
          value.authorization.length > 16400 ||
          typeof value.origin !== "string" ||
          !Number.isFinite(value.expiresAt) ||
          !Number.isFinite(value.ticketExpiresAt) ||
          value.ticketExpiresAt <= Date.now() ||
          value.ticketExpiresAt > value.expiresAt ||
          value.origin !== origin
        )
          throw new Error()
        const context = diagnosticContext(value.correlation)
        grant = {
          ...value,
          correlation: context,
        }
      } catch {
        throw new AuthenticationError()
      }
      const session = voiceSessionSchema.parse(await check(grant))
      if (session.status !== "starting") throw new AuthenticationError()
      if (!(await options.store.transport.consume(authority(ticket, grant))))
        throw new AuthenticationError()
      return grant
    },
  }
}
