import { createServer, type IncomingMessage } from "node:http"
import type { FastifyInstance } from "fastify"
import type { ServiceConfig } from "./config.js"

export function operationalPath(path: string): boolean {
  return (
    path === "/metrics" ||
    path.startsWith("/health/") ||
    path.startsWith("/internal/")
  )
}

const listeners = new WeakMap<FastifyInstance, ReturnType<typeof operations>>()

function operations(app: FastifyInstance) {
  const requests = new WeakSet<IncomingMessage>()
  // Supported Fastify routing API: both listeners share hooks, registry and state.
  // The marker is owned by this accepting server, never by a forwarded header.
  const server = createServer((request, response) => {
    requests.add(request)
    app.routing(request, response)
  })
  server.requestTimeout = 10000
  server.on("upgrade", (_request, socket) => {
    socket.on("error", () => {})
    socket.end(
      "HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      () => socket.destroy()
    )
  })
  return {
    server,
    requests,
    close: undefined as Promise<void> | undefined,
  }
}

export function configureOperationalListener(
  app: FastifyInstance,
  config: ServiceConfig
): { stop: () => void; join: () => Promise<void> } {
  if (config.PUBLIC_PORT === undefined) return { stop() {}, async join() {} }
  const owned = operations(app)
  listeners.set(app, owned)
  app.addHook("onRequest", async (request, reply) => {
    let path = request.routeOptions.url ?? ""
    // CORS uses a wildcard OPTIONS route. This only denies public operational
    // preflights; it never grants access to the operational accepting server.
    if (request.method === "OPTIONS" && path === "*") {
      try {
        path = decodeURIComponent(new URL(request.url, "http://local").pathname)
      } catch {
        path = ""
      }
    }
    if (operationalPath(path) !== owned.requests.has(request.raw))
      return reply.code(404).send({
        error: { code: "NOT_FOUND", message: "Route not found" },
        requestId: request.id,
      })
  })
  return {
    stop() {
      owned.close ??= new Promise<void>((resolve, reject) => {
        owned.server.close((error) => {
          if (
            error &&
            (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING"
          )
            reject(error)
          else resolve()
        })
        owned.server.closeIdleConnections()
      })
      // The primary listener may still be draining when the secondary finishes.
      void owned.close.catch(() => {})
    },
    async join() {
      await owned.close
    },
  }
}

export async function listenOperational(
  app: FastifyInstance,
  config: ServiceConfig
): Promise<void> {
  const owned = listeners.get(app)
  if (!owned) return
  await new Promise<void>((resolve, reject) => {
    const failed = (error: Error) => {
      owned.server.removeListener("listening", listening)
      reject(error)
    }
    const listening = () => {
      owned.server.removeListener("error", failed)
      resolve()
    }
    owned.server.once("error", failed)
    owned.server.once("listening", listening)
    owned.server.listen(config.PORT, config.HOST)
  })
}
