import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import type {
  Agent,
  AgentOptions,
  ClientRequest,
  RequestOptions,
} from "node:http"
import { Socket, type LookupFunction } from "node:net"
import type { Duplex } from "node:stream"
import { ExportResultCode, getStringFromEnv } from "@opentelemetry/core"
import { diag } from "@opentelemetry/api"
import { JsonTraceSerializer } from "@opentelemetry/otlp-transformer"
import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace"
import { DiagnosticLookup, lookupFailure } from "./diagnostic-lookup.js"

export type DiagnosticSignal = "TRACES" | "METRICS"

// Preserve the pinned SDK's signal-specific ?? generic TLS file selection.
// File contents stay in the parent and are never passed to the lookup child.
function tlsFile(
  signal: DiagnosticSignal,
  field: "CERTIFICATE" | "CLIENT_CERTIFICATE" | "CLIENT_KEY",
  warning: string
) {
  const path =
    getStringFromEnv("OTEL_EXPORTER_OTLP_" + signal + "_" + field) ??
    getStringFromEnv("OTEL_EXPORTER_OTLP_" + field)
  if (path === undefined) return
  try {
    return readFileSync(resolve(process.cwd(), path))
  } catch {
    diag.warn(warning)
    return
  }
}

export interface SharedLookup {
  readonly lookup: LookupFunction
  close(): Promise<void>
}

/**
 * Serializes at most two diagnostic signals (traces + metrics) onto one
 * DiagnosticLookup owner so peak active lookup children never exceeds 1.
 */
export function createSharedLookup(
  owner: DiagnosticLookup = new DiagnosticLookup()
): SharedLookup {
  type Waiter = {
    hostname: string
    options: Parameters<LookupFunction>[1]
    callback: Parameters<LookupFunction>[2]
  }
  let active = false
  let closed = false
  let queued: Waiter | undefined
  let closing: Promise<void> | undefined

  const start = (
    hostname: string,
    options: Parameters<LookupFunction>[1],
    callback: Parameters<LookupFunction>[2]
  ) => {
    active = true
    owner.lookup(hostname, options, (error, address, family) => {
      active = false
      const next = closed ? undefined : queued
      queued = undefined
      if (next) start(next.hostname, next.options, next.callback)
      if (Array.isArray(address)) callback(error, address)
      else callback(error, address, family!)
    })
  }

  return {
    lookup(hostname, options, callback) {
      if (closed) {
        queueMicrotask(() => callback(lookupFailure(), ""))
        return
      }
      if (!active) {
        start(hostname, options, callback)
        return
      }
      if (queued) {
        queueMicrotask(() => callback(lookupFailure(), ""))
        return
      }
      queued = { hostname, options, callback }
    },
    close(): Promise<void> {
      closed = true
      const waiter = queued
      queued = undefined
      if (waiter) queueMicrotask(() => waiter.callback(lookupFailure(), ""))
      return (closing ??= owner.close())
    },
  }
}

type AgentClass = new (options: AgentOptions) => Agent
type HttpRequestFn = (
  url: URL,
  options: RequestOptions,
  callback?: (res: import("node:http").IncomingMessage) => void
) => ClientRequest

export function createDiagnosticTransport(
  endpoint: string,
  dependencies: {
    signal?: DiagnosticSignal
    authorization?: string
    lookup?: DiagnosticLookup | SharedLookup
    ownsLookup?: boolean
    loadAgent?: (protocol: string) => Promise<AgentClass>
    timeoutMillis?: number
  } = {}
) {
  const signal: DiagnosticSignal = dependencies.signal ?? "TRACES"
  const timeoutMillis = dependencies.timeoutMillis ?? 750
  const lookups = dependencies.lookup ?? new DiagnosticLookup()
  const ownsLookup = dependencies.ownsLookup ?? true
  const parsedUrl = new URL(endpoint)
  const agents = new Set<Agent>()
  const sockets = new Map<Duplex, Promise<void>>()
  const activeRequests = new Set<ClientRequest>()
  const inFlightWork = new Set<Promise<void>>()
  const tls = {
    ca: tlsFile(signal, "CERTIFICATE", "Failed to read root certificate file"),
    cert: tlsFile(
      signal,
      "CLIENT_CERTIFICATE",
      "Failed to read client certificate chain file"
    ),
    key: tlsFile(
      signal,
      "CLIENT_KEY",
      "Failed to read client certificate private key file"
    ),
  }

  let closed = false
  let closing: Promise<void> | undefined
  let cachedTransport:
    | Promise<{ agent: Agent; request: HttpRequestFn }>
    | undefined

  const trackSocket = (socket: Duplex | null | undefined) => {
    if (!socket || sockets.has(socket)) return
    const exited = new Promise<void>((resolve) =>
      socket.once("close", () => {
        sockets.delete(socket)
        resolve()
      })
    )
    sockets.set(socket, exited)
  }

  const getTransport = () => {
    if (closed) return Promise.reject(lookupFailure())
    if (!cachedTransport) {
      cachedTransport = (async () => {
        if (closed) throw lookupFailure()
        const protocol = parsedUrl.protocol
        const httpMod =
          protocol === "http:"
            ? await import("node:http")
            : await import("node:https")
        const AgentType: AgentClass = dependencies.loadAgent
          ? await dependencies.loadAgent(protocol)
          : httpMod.Agent
        if (closed) throw lookupFailure()
        const agent: Agent = new AgentType({
          keepAlive: true,
          lookup: lookups.lookup,
          ...(protocol === "https:" ? tls : {}),
        })
        const connect = agent.createConnection.bind(agent)
        agent.createConnection = (options, callback) => {
          if (closed) {
            const denied = new Socket()
            if (callback) {
              denied.destroy()
              queueMicrotask(() => callback(lookupFailure(), denied))
              return
            }
            return denied.destroy(lookupFailure())
          }
          const socket = connect(
            options,
            callback
              ? (error, stream) => {
                  trackSocket(stream)
                  callback(error, stream)
                }
              : undefined
          )
          trackSocket(socket)
          return socket
        }
        agents.add(agent)
        return { agent, request: httpMod.request as HttpRequestFn }
      })()
      // Allow retry on subsequent send if a non-closed transient error occurred.
      cachedTransport.catch(() => {
        cachedTransport = undefined
      })
    }
    return cachedTransport
  }

  const send = (
    payload: Uint8Array,
    timeout = timeoutMillis
  ): Promise<boolean> => {
    if (closed) return Promise.resolve(false)
    let done = false
    const work = (async (): Promise<boolean> => {
      try {
        const { agent, request } = await getTransport()
        if (closed) return false
        const headers: Record<string, string> = {
          "content-type": "application/json",
          "content-length": String(payload.byteLength),
        }
        if (dependencies.authorization)
          headers.authorization = dependencies.authorization
        return await new Promise<boolean>((resolve) => {
          const finish = (ok: boolean) => {
            if (done) return
            done = true
            activeRequests.delete(req)
            resolve(ok)
          }
          // Node http/https.request never follows 3xx redirects; credentials stay bound to parsedUrl.
          const req = request(
            parsedUrl,
            { method: "POST", agent, headers },
            (res) => {
              // Discard receiver response bodies immediately so 401/429 payloads never leak.
              res.resume()
              res.once("end", () => {
                const status = res.statusCode ?? 0
                finish(status >= 200 && status <= 299)
              })
              res.once("error", () => finish(false))
              res.once("close", () => finish(false))
            }
          )
          activeRequests.add(req)
          req.setTimeout(timeout, () => {
            req.destroy()
            finish(false)
          })
          req.once("error", () => finish(false))
          req.once("close", () => finish(false))
          if (closed) {
            req.destroy()
            finish(false)
            return
          }
          req.end(payload)
        })
      } catch {
        return false
      }
    })()
    const tracked = work.then(
      () => {},
      () => {}
    )
    inFlightWork.add(tracked)
    void tracked.finally(() => inFlightWork.delete(tracked))
    return work
  }

  let traceInFlight: Promise<void> | undefined
  let exporterClosed = false
  const exporter: SpanExporter = {
    export(spans: ReadableSpan[], resultCallback) {
      if (closed || exporterClosed || traceInFlight) {
        resultCallback({ code: ExportResultCode.FAILED })
        return
      }
      const serialized = JsonTraceSerializer.serializeRequest(spans)
      if (!serialized) {
        resultCallback({ code: ExportResultCode.FAILED })
        return
      }
      const run = send(serialized, timeoutMillis)
        .then((ok) => {
          resultCallback({
            code: ok ? ExportResultCode.SUCCESS : ExportResultCode.FAILED,
          })
        })
        .finally(() => {
          traceInFlight = undefined
        })
      traceInFlight = run
    },
    async shutdown() {
      exporterClosed = true
      await traceInFlight
    },
    async forceFlush() {
      await traceInFlight
    },
  }

  return {
    exporter,
    send,
    close(): Promise<void> {
      closed = true
      return (closing ??= (async () => {
        let failure = false
        for (const req of activeRequests) {
          try {
            req.destroy()
          } catch {
            failure = true
          }
        }
        const lookupClose = ownsLookup ? lookups.close() : Promise.resolve()
        for (const agent of agents) {
          try {
            agent.destroy()
          } catch {
            failure = true
          }
        }
        const exporterClose = Promise.resolve()
          .then(() => exporter.shutdown())
          .catch(() => {})
        let timer: NodeJS.Timeout | undefined
        const deadline = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(lookupFailure()), 1000)
        })
        // Socket close events and in-flight work share the same finite join budget.
        const results = await Promise.allSettled(
          [
            lookupClose,
            Promise.all([...sockets.values()]),
            Promise.all([...inFlightWork]),
            exporterClose,
          ].map((work) => Promise.race([work, deadline]))
        )
        clearTimeout(timer)
        if (
          results.some((result) => result.status === "rejected") ||
          sockets.size
        )
          failure = true
        if (failure) throw lookupFailure()
      })())
    },
  }
}
