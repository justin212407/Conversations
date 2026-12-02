import { Agent as HttpAgent, request as httpRequest } from "node:http"
import { Agent as HttpsAgent, request as httpsRequest } from "node:https"
import type { ClientRequest, IncomingMessage } from "node:http"
import { Socket, type LookupFunction } from "node:net"
import type { Duplex } from "node:stream"
import { isUtf8 } from "node:buffer"
import WebSocket from "ws"
import { BoundedLookup } from "@conversations/service-runtime"
import { VoiceProviderError, voiceProviderLimits } from "./types.js"

export interface LookupOwner {
  readonly lookup: LookupFunction
  close(): Promise<void>
}

export interface TransportSettings {
  readonly asrUrl: string
  readonly liveUrl: string
  readonly lookup: () => LookupOwner
  readonly setupMs: number
  readonly transcriptionMs: number
  readonly inputMs: number
  readonly responseMs: number
  readonly joinMs: number
}

export const googleSettings: TransportSettings = Object.freeze({
  asrUrl:
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
  liveUrl:
    "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent",
  lookup: () => new BoundedLookup(),
  setupMs: voiceProviderLimits.setupMs,
  transcriptionMs: voiceProviderLimits.transcriptionMs,
  inputMs: voiceProviderLimits.inputMs,
  responseMs: voiceProviderLimits.responseMs,
  joinMs: voiceProviderLimits.joinMs,
})

/** One request/connection owns native DNS, agent, sockets and close events. */
export class NetworkOwner {
  private readonly resolver: LookupOwner
  private readonly agent: HttpAgent
  private readonly sockets = new Map<Duplex, Promise<void>>()
  private readonly requests = new Map<ClientRequest, Promise<void>>()
  private websocket: WebSocket | undefined
  private websocketClosed: Promise<void> | undefined
  private closed = false
  private closing: Promise<void> | undefined

  constructor(
    private readonly url: string,
    private readonly settings: TransportSettings
  ) {
    this.resolver = settings.lookup()
    this.agent =
      url.startsWith("https:") || url.startsWith("wss:")
        ? new HttpsAgent({ keepAlive: false, lookup: this.resolver.lookup })
        : new HttpAgent({ keepAlive: false, lookup: this.resolver.lookup })
    const connect = this.agent.createConnection.bind(this.agent)
    this.agent.createConnection = (options, callback) => {
      if (this.closed) {
        const denied = new Socket()
        denied.on("error", () => {})
        denied.destroy()
        if (callback) {
          queueMicrotask(() =>
            callback(new VoiceProviderError("interrupted"), denied)
          )
          return
        }
        return denied
      }
      const socket = connect(
        options,
        callback
          ? (error, stream) => {
              this.track(stream)
              callback(error, stream)
            }
          : undefined
      )
      this.track(socket)
      return socket
    }
  }

  private track(socket: Duplex | null | undefined) {
    if (!socket || this.sockets.has(socket)) return
    const closed = new Promise<void>((resolve) => {
      socket.once("close", () => {
        this.sockets.delete(socket)
        resolve()
      })
    })
    this.sockets.set(socket, closed)
    if (this.closed) socket.destroy()
  }

  post(apiKey: string, body: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        reject(new VoiceProviderError("interrupted"))
        return
      }
      let response: IncomingMessage | undefined
      let total = 0
      const chunks: Buffer[] = []
      const fail = () => {
        response?.destroy()
        reject(new VoiceProviderError("provider_error"))
      }
      try {
        const request = (
          this.url.startsWith("https:") ? httpsRequest : httpRequest
        )(
          this.url,
          {
            method: "POST",
            agent: this.agent,
            headers: {
              "x-goog-api-key": apiKey,
              "content-type": "application/json",
              "content-length": Buffer.byteLength(body),
            },
          },
          (incoming) => {
            response = incoming
            // No redirect following, alternate origin or raw failure-body exposure.
            if (incoming.statusCode !== 200) {
              fail()
              return
            }
            incoming.on("error", fail)
            incoming.on("aborted", fail)
            incoming.on("data", (chunk: Buffer) => {
              total += chunk.length
              if (total > voiceProviderLimits.responseBytes) {
                chunks.length = 0
                fail()
                return
              }
              chunks.push(chunk)
            })
            incoming.on("end", () => {
              if (this.closed) {
                reject(new VoiceProviderError("interrupted"))
                return
              }
              try {
                const bytes = Buffer.concat(chunks)
                if (!isUtf8(bytes))
                  throw new VoiceProviderError("provider_error")
                resolve(JSON.parse(bytes.toString("utf8")))
              } catch {
                fail()
              } finally {
                chunks.length = 0
              }
            })
          }
        )
        this.requests.set(
          request,
          new Promise<void>((done) =>
            request.once("close", () => {
              this.requests.delete(request)
              done()
            })
          )
        )
        request.on("error", () =>
          reject(new VoiceProviderError("provider_unavailable"))
        )
        request.end(body)
      } catch {
        reject(new VoiceProviderError("provider_unavailable"))
      }
    })
  }

  connect(apiKey: string): WebSocket {
    if (this.closed) throw new VoiceProviderError("interrupted")
    const socket = new WebSocket(this.url, {
      headers: { "x-goog-api-key": apiKey },
      agent: this.agent,
      followRedirects: false,
      maxPayload: voiceProviderLimits.queueBytes,
      perMessageDeflate: false,
      handshakeTimeout: this.settings.setupMs,
    })
    // Keep the error event handled through the close join, including after abort.
    socket.on("error", () => {})
    this.websocket = socket
    this.websocketClosed = new Promise((resolve) =>
      socket.once("close", () => resolve())
    )
    return socket
  }

  close(graceful = false): Promise<void> {
    this.closed = true
    return (this.closing ??= (async () => {
      let timer: NodeJS.Timeout | undefined
      let gracefulTimer: NodeJS.Timeout | undefined
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new VoiceProviderError("provider_error")),
          this.settings.joinMs
        )
      })
      try {
        for (const request of this.requests.keys()) request.destroy()
        const socket = this.websocket
        if (socket && socket.readyState !== WebSocket.CLOSED) {
          if (graceful && socket.readyState === WebSocket.OPEN) {
            socket.close(1000)
            gracefulTimer = setTimeout(
              () => socket.terminate(),
              Math.min(100, this.settings.joinMs / 2)
            )
          } else socket.terminate()
        }
        if (!graceful) {
          this.agent.destroy()
          for (const socket of this.sockets.keys()) socket.destroy()
        }
        // Close socket/request intake before resolver cancellation: even a late
        // successful lookup callback cannot begin a new TCP connection.
        const lookupClose = this.resolver.close()
        // Await native resolver exit before taking the socket snapshot: no late
        // connection callback can escape after an aborted OS lookup settles.
        await Promise.race([lookupClose, deadline])
        await Promise.race([
          Promise.all([
            ...this.requests.values(),
            ...this.sockets.values(),
            this.websocketClosed,
          ]),
          deadline,
        ])
        this.agent.destroy()
        if (this.sockets.size || this.requests.size)
          throw new VoiceProviderError("provider_error")
      } catch {
        this.agent.destroy()
        for (const socket of this.sockets.keys()) socket.destroy()
        throw new VoiceProviderError("provider_error")
      } finally {
        clearTimeout(timer)
        clearTimeout(gracefulTimer)
      }
    })())
  }
}
