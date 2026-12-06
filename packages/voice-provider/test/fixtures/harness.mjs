import { createServer } from "node:http"
import { once } from "node:events"
import { Buffer } from "node:buffer"
import { setTimeout } from "node:timers"
import { WebSocketServer } from "ws"
import { providerWithTransport } from "../../dist/provider.js"
import { googleSettings } from "../../dist/transport.js"
const { AbortController } = globalThis

export const key = "synthetic-private-test-key"
export const asr = (text = "Say ready.") => ({
  candidates: [
    {
      content: {
        role: "model",
        parts: [{ text: JSON.stringify({ transcript: text }) }],
      },
      finishReason: "STOP",
    },
  ],
})
export const output = (text = "Ready.", bytes = 6_002) => ({
  serverContent: {
    modelTurn: {
      parts: [
        {
          inlineData: {
            mimeType: "audio/pcm;rate=24000",
            data: Buffer.alloc(bytes, 7).toString("base64"),
          },
        },
      ],
    },
    outputTranscription: { text },
    generationComplete: true,
    turnComplete: true,
  },
})

export async function fixture(t, options = {}) {
  const requests = []
  const messages = []
  const sockets = new Set()
  const rawSockets = new Set()
  const server = createServer((request, response) => {
    const chunks = []
    request.on("data", (chunk) => chunks.push(chunk))
    request.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8")
      requests.push({
        url: request.url,
        headers: request.headers,
        body: JSON.parse(body),
      })
      if (options.http) options.http(request, response, requests.at(-1))
      else {
        response.writeHead(200, { "content-type": "application/json" })
        response.end(JSON.stringify(asr()))
      }
    })
  })
  const websocket = new WebSocketServer({ noServer: true })
  server.on("connection", (socket) => {
    rawSockets.add(socket)
    socket.once("close", () => rawSockets.delete(socket))
  })
  server.on("upgrade", (request, socket, head) => {
    requests.push({ url: request.url, headers: request.headers })
    if (options.upgrade) {
      socket.on("end", () => socket.end())
      options.upgrade(request, socket, head)
      socket.resume()
      return
    }
    websocket.handleUpgrade(request, socket, head, (client) =>
      websocket.emit("connection", client)
    )
  })
  websocket.on("connection", (socket) => {
    sockets.add(socket)
    socket.on("error", () => {})
    socket.on("close", () => sockets.delete(socket))
    socket.on("message", (bytes) => {
      const data = JSON.parse(bytes.toString())
      messages.push(data)
      if (options.message) options.message(data, socket)
      else if (data.setup) socket.send(JSON.stringify({ setupComplete: {} }))
      else if (data.realtimeInput?.activityEnd)
        socket.send(JSON.stringify(output()))
    })
    options.connected?.(socket)
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  const settings = {
    ...googleSettings,
    asrUrl: `http://127.0.0.1:${address.port}/transcribe`,
    liveUrl: `ws://127.0.0.1:${address.port}/live`,
    setupMs: 500,
    transcriptionMs: 500,
    inputMs: 500,
    responseMs: 500,
    joinMs: 500,
    ...options.settings,
  }
  const provider = providerWithTransport(key, settings)
  t.after(async () => {
    await provider.close().catch(() => {})
    for (const socket of sockets) socket.terminate()
    for (const socket of rawSockets) socket.destroy()
    server.closeAllConnections()
    await new Promise((resolve) => websocket.close(resolve))
    await new Promise((resolve) => server.close(resolve))
  })
  return { provider, requests, messages, sockets, rawSockets, settings, server }
}

export function response(provider, options = {}) {
  const emitted = []
  const controller = new AbortController()
  const live = provider.openResponse({
    context: [],
    signal: controller.signal,
    onOutput: (value) => emitted.push(value),
    ...options,
  })
  return { live, controller, emitted }
}

export async function waitFor(check) {
  const deadline = Date.now() + 1500
  while (!check()) {
    if (Date.now() > deadline) throw new Error("Fixture condition deadline")
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}
