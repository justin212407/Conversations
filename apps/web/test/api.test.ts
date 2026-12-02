import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import {
  createWorkspaceApi,
  WorkspaceError,
  sessionTokenSource,
} from "../modules/workspace/api"

test("browser API sends only verified bearer commands and keeps dependency details out of safe errors", async () => {
  let captured: RequestInit | undefined
  const api = createWorkspaceApi({
    url: "https://api.fixture",
    getToken: async () => "local-signed-session",
    fetch: async (_url, init) => {
      captured = init
      return new Response(
        JSON.stringify({
          error: {
            code: "INPUT_LIMIT_EXCEEDED",
            message: "PRIVATE SDK transcript credential",
          },
        }),
        { status: 413 }
      )
    },
  })
  await assert.rejects(
    api.submit("owned-id", { clientRequestId: "stable-id", content: "Prompt" }),
    (error) =>
      error instanceof WorkspaceError &&
      error.status === 413 &&
      error.code === "INPUT_LIMIT_EXCEEDED" &&
      !error.message.includes("PRIVATE") &&
      !error.uncertain
  )
  assert.equal(captured?.redirect, "error")
  assert.equal(captured?.cache, "no-store")
  assert.equal(
    new Headers(captured?.headers).get("authorization"),
    "Bearer local-signed-session"
  )
  const noSession = createWorkspaceApi({
    url: "https://api.fixture",
    getToken: async () => null,
    fetch: async () => {
      throw new Error("Must not call network")
    },
  })
  await assert.rejects(
    noSession.account(),
    (error) => error instanceof WorkspaceError && error.status === 401
  )
  const unavailable = createWorkspaceApi({
    url: "https://api.fixture",
    getToken: async () => "fixture",
    fetch: async () => {
      throw new Error("PRIVATE network URL")
    },
  })
  await assert.rejects(
    unavailable.account(),
    (error) =>
      error instanceof WorkspaceError &&
      error.uncertain &&
      !error.message.includes("PRIVATE")
  )
})

test("voice REST owns exact admission/status/ticket/Stop shapes and rejects unsafe audio grant URLs", async () => {
  const id = randomUUID(),
    sid = randomUUID(),
    requestId = randomUUID()
  const session = {
    sessionId: sid,
    operationId: sid,
    conversationId: id,
    status: "starting",
    joinExpiresAt: new Date(Date.now() + 30000).toISOString(),
    expiresAt: new Date(Date.now() + 300000).toISOString(),
    failureCode: null,
  }
  const ticket = "x".repeat(43)
  const requests: {
    url: string
    method?: string
    body?: string | null
    authorization: string | null
  }[] = []
  let audioUrl = "wss://api.fixture/v1/voice/audio?ticket=" + ticket
  const api = createWorkspaceApi({
    url: "https://api.fixture",
    getToken: async () => "fixture-session",
    fetch: async (input, options) => {
      const url = String(input)
      requests.push({
        url,
        method: options?.method,
        body: typeof options?.body === "string" ? options.body : null,
        authorization: new Headers(options?.headers).get("authorization"),
      })
      return new Response(
        JSON.stringify(
          url.endsWith("audio-ticket")
            ? { ticket, url: audioUrl, expiresAt: session.joinExpiresAt }
            : session
        ),
        { status: 200 }
      )
    },
  })
  await api.voice.start(id, requestId)
  await api.voice.status(id, sid)
  await api.voice.ticket(id, sid)
  await api.voice.end(id, sid)
  assert.deepEqual(
    requests.map((r) => [r.method, r.body]),
    [
      ["POST", JSON.stringify({ clientRequestId: requestId })],
      ["GET", null],
      ["POST", "{}"],
      ["POST", "{}"],
    ]
  )
  assert.ok(
    requests.every(
      (r) =>
        r.authorization === "Bearer fixture-session" &&
        !r.url.includes("fixture-session")
    )
  )
  for (const url of [
    "ws://api.fixture/v1/voice/audio?ticket=" + ticket,
    "wss://@api.fixture/v1/voice/audio?ticket=" + ticket,
    "wss://api.fixture/v1/voice/audio?ticket=" + ticket + "#",
    "wss://api.fixture/v1/voice/audio?ticket=" + ticket + "&key=private",
    " wss://api.fixture/v1/voice/audio?ticket=" + ticket,
    "wss://api.fixture/other?ticket=" + ticket,
  ]) {
    audioUrl = url
    await assert.rejects(
      api.voice.ticket(id, sid),
      (error) => error instanceof WorkspaceError && error.status === 503
    )
  }
})
test("session token callback stays stable while Clerk refreshes, and signed-out identity never supplies a token", async () => {
  const source = sessionTokenSource("fixture-user"),
    get = source.getToken
  source.update(async () => "first")
  assert.equal(await get(), "first")
  source.update(async () => "refreshed")
  assert.equal(source.getToken, get)
  assert.equal(await get(), "refreshed")
  const signedOut = sessionTokenSource(null)
  signedOut.update(async () => "never-expose")
  assert.equal(await signedOut.getToken(), null)
})
