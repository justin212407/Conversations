import WebSocket, { WebSocketServer } from "ws"
import type { Server, IncomingMessage } from "node:http"
import type { Duplex } from "node:stream"
import type { Redis } from "ioredis"
import {
  ConversationConflict,
  type Account,
  type ConversationStore,
} from "@conversations/database"
import type { Diagnostics, VoiceConfig } from "@conversations/service-runtime"
import {
  VOICE_LIMITS,
  type VoiceSession,
  type RequestCorrelation,
} from "@conversations/shared"
import type { VoiceProvider } from "@conversations/voice-provider"
import type { AuthConfig } from "./auth.js"
import { createVoiceGrants, type VoiceGrant } from "./voice-grants.js"
import { VoiceConnection, joined } from "./voice-connection.js"

export class VoiceUnavailable extends Error {
  constructor() {
    super("Voice temporarily unavailable")
  }
}
interface PendingUpgrade {
  socket: Duplex
  work: Promise<void>
  settle?: () => Promise<void>
}

/** One API process owns its pending upgrades and all audio connections. */
export function createVoiceRelay(options: {
  store: ConversationStore
  redis: Redis
  auth: AuthConfig | undefined
  config: VoiceConfig | undefined
  providerFactory: (() => VoiceProvider) | undefined
  diagnostics?: Diagnostics
}) {
  const { store, redis, config, providerFactory, diagnostics } = options
  const grants = config
    ? createVoiceGrants({ store, redis, config, auth: options.auth })
    : undefined
  const connections = new Map<string, VoiceConnection>()
  const pending = new Set<PendingUpgrade>()
  const wss = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    perMessageDeflate: false,
    maxPayload: VOICE_LIMITS.frameHeaderBytes + VOICE_LIMITS.inputFrameBytes,
  })
  let server: Server | undefined
  let stopping = false
  let closing: Promise<void> | undefined
  let sweepTimer: NodeJS.Timeout | undefined
  let sweepWork: Promise<void> | undefined
  function available() {
    if (stopping || !providerFactory || !grants || !config)
      throw new VoiceUnavailable()
    return { providerFactory, grants, config }
  }
  function reject(socket: Duplex, status = 401) {
    if (!socket.destroyed) {
      socket.end(
        "HTTP/1.1 " +
          status +
          " " +
          (status === 503 ? "Service Unavailable" : "Unauthorized") +
          "\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
        () => socket.destroy()
      )
    }
  }
  const upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on("error", () => {})
    if (!request.url?.startsWith("/v1/voice/audio")) {
      reject(socket)
      return
    }
    if (
      stopping ||
      pending.size + connections.size >= VOICE_LIMITS.serverSessions
    ) {
      reject(socket, 503)
      return
    }
    const match = request.url.match(
      /^\/v1\/voice\/audio\?ticket=([A-Za-z0-9_-]{43})$/
    )
    if (!match || typeof request.headers.origin !== "string") {
      reject(socket)
      return
    }
    let disconnected = false
    const rawClosed = new Promise<void>((resolve) =>
      socket.once("close", () => {
        disconnected = true
        resolve()
      })
    )
    const timer = setTimeout(() => {
      disconnected = true
      reject(socket)
    }, VOICE_LIMITS.setupMs)
    const job: PendingUpgrade = { socket, work: Promise.resolve() }
    pending.add(job)
    job.work = (async () => {
      let grant: VoiceGrant | undefined
      let token: string | undefined
      let handedOff = false
      try {
        const usable = available()
        grant = await usable.grants.redeem(match[1]!, request.headers.origin)
        if (stopping || disconnected || socket.destroyed) return
        const claimed = await store.voice.claim(
          grant.accountId,
          grant.conversationId,
          grant.sessionId,
          grant.correlation
        )
        token = claimed.executionToken
        if (stopping || disconnected || socket.destroyed) return
        const owned = grant
        // handleUpgrade may reject an invalid handshake before invoking callback.
        let accepted: WebSocket | undefined
        wss.handleUpgrade(request, socket, head, (ws) => {
          accepted = ws
        })
        if (!accepted || accepted.readyState !== WebSocket.OPEN) return
        const connection = new VoiceConnection({
          socket: accepted,
          store,
          providerFactory: usable.providerFactory,
          grant: owned,
          token,
          session: claimed.session,
          config: usable.config,
          diagnostics,
          verify: async () => {
            await usable.grants.check(owned)
            return store.voice.checkOwner(
              owned.accountId,
              owned.conversationId,
              owned.sessionId,
              claimed.executionToken
            )
          },
          released: () => connections.delete(owned.sessionId),
        })
        connections.set(owned.sessionId, connection)
        handedOff = true
      } catch {
        diagnostics?.count("socket.connect", "failed", "unauthorized")
        reject(socket)
      } finally {
        clearTimeout(timer)
        if (!handedOff) {
          // Capacity and a late claim stay owned through observed raw close.
          socket.destroy()
          await joined(rawClosed)
        }
        if (grant && token && !handedOff) {
          const owner = [
            grant.accountId,
            grant.conversationId,
            grant.sessionId,
          ] as const
          const executionToken = token
          const correlation = grant.correlation
          // Only a joined, never-handed-off claim is eligible for persistence
          // retries. Unjoined sockets are never released by a map/clock check.
          job.settle = async () => {
            const state = await store.voice.requestEnd(...owner, correlation)
            try {
              await store.voice.settle(
                ...owner,
                executionToken,
                {
                  status: "interrupted",
                  failureCode: "interrupted",
                },
                correlation
              )
            } catch (error) {
              if (
                !(error instanceof ConversationConflict) ||
                !["ended", "failed", "interrupted"].includes(state.status)
              )
                throw error
              // The expiry sweep may already have committed an immutable result.
              // Confirm it with this claim's original token before releasing it.
              await store.voice.settle(
                ...owner,
                executionToken,
                {
                  status: state.status as "ended" | "failed" | "interrupted",
                  failureCode: state.failureCode ?? undefined,
                },
                correlation
              )
            }
          }
          await job.settle()
        }
      }
    })().then(
      () => {
        pending.delete(job)
      },
      () => {
        // Keep failed claim cleanup owned and visible to close; never fake release.
        diagnostics?.count("voice.end", "failed", "dependency_unavailable")
      }
    )
  }
  const sweep = () => {
    if (stopping || sweepWork) return
    sweepWork = store.voice
      .recoverExpired(20)
      .then(async () => {
        // At most twenty pending receipts exist. Retry only owned database
        // settlement, once per sweep; no audio/provider operation is replayed.
        for (const job of [...pending]) {
          if (!job.settle) continue
          await job.work
          try {
            await job.settle()
            pending.delete(job)
          } catch {
            diagnostics?.count("voice.end", "failed", "dependency_unavailable")
          }
        }
        for (const connection of [...connections.values()]) {
          try {
            await connection.recoverSettlement()
          } catch {
            // The connection records each recovery attempt's own outcome.
          }
        }
      })
      .catch(() => {
        diagnostics?.count(
          "runtime.recover",
          "failed",
          "dependency_unavailable"
        )
      })
      .finally(() => {
        sweepWork = undefined
      })
  }
  return {
    async start(
      accountId: string,
      conversationId: string,
      requestId: string,
      correlation?: RequestCorrelation
    ) {
      available()
      await redis.ping()
      return store.voice.start(
        accountId,
        conversationId,
        requestId,
        correlation
      )
    },
    status(accountId: string, conversationId: string, sessionId: string) {
      return store.voice.get(accountId, conversationId, sessionId)
    },
    async issueTicket(
      account: Pick<Account, "id" | "clerkSubject">,
      conversationId: string,
      sessionId: string,
      origin: string | undefined,
      authorization: string | undefined,
      correlation?: RequestCorrelation
    ) {
      const usable = available()
      return usable.grants.issue(
        account,
        conversationId,
        sessionId,
        origin,
        authorization,
        correlation
      )
    },
    async end(
      accountId: string,
      conversationId: string,
      sessionId: string,
      correlation?: RequestCorrelation
    ): Promise<VoiceSession> {
      const session = await store.voice.requestEnd(
        accountId,
        conversationId,
        sessionId,
        correlation
      )
      // requestEnd returns a durable terminal result or the current ending state.
      if (session.status !== "ending") return session
      await connections.get(session.sessionId)?.finish("ended")
      return store.voice.get(accountId, conversationId, sessionId)
    },
    bind(value: Server) {
      if (server || stopping) throw new VoiceUnavailable()
      server = value
      server.on("upgrade", upgrade)
      sweepTimer = setInterval(sweep, 1000)
      sweep()
    },
    stop() {
      if (stopping) return
      stopping = true
      clearInterval(sweepTimer)
      server?.off("upgrade", upgrade)
      for (const job of pending) job.socket.destroy()
      for (const connection of connections.values())
        void connection.finish("interrupted", "interrupted").catch(() => {})
    },
    close(): Promise<void> {
      this.stop()
      return (closing ??= (async () => {
        const results = await Promise.allSettled([
          ...[...pending].map((job) => joined(job.work)),
          ...[...connections.values()].map(async (connection) => {
            try {
              await connection.finish("interrupted", "interrupted")
            } catch {
              // A failed durable confirmation may be the only remaining owner.
              // This joins/retries that receipt only, never provider cleanup.
              await connection.recoverSettlement()
              await connection.finish("interrupted", "interrupted")
            }
          }),
          joined(sweepWork ?? Promise.resolve()),
        ])
        await new Promise<void>((resolve) => wss.close(() => resolve()))
        if (
          results.some((result) => result.status === "rejected") ||
          pending.size ||
          connections.size
        )
          throw new VoiceUnavailable()
      })())
    },
  }
}
export type VoiceRelay = ReturnType<typeof createVoiceRelay>
