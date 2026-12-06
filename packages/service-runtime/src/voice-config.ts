import { parseTransportUrl } from "./transport-url.js"

/** Private API configuration; never include this object in a browser response. */
export interface VoiceConfig {
  publicUrl: string
  redisPrefix: string
  accessCheckMs: number
  heartbeatMs: number
}

export function loadVoiceConfig(
  env: NodeJS.ProcessEnv = process.env
): VoiceConfig | undefined {
  const supplied = env.VOICE_PUBLIC_URL
  const enabled = !!env.GOOGLE_GENERATIVE_AI_API_KEY || supplied !== undefined
  if (!enabled) return
  const publicUrl =
    supplied ??
    (env.NODE_ENV === "production" ? "" : "ws://localhost:4300/v1/voice/audio")
  const url = parseTransportUrl(publicUrl)
  const redisPrefix = env.VOICE_REDIS_PREFIX ?? "conversations-voice"
  const accessCheckMs = Number(env.VOICE_ACCESS_CHECK_MS ?? 5000)
  const heartbeatMs = Number(env.VOICE_HEARTBEAT_MS ?? 15000)
  if (
    !url ||
    !["ws:", "wss:"].includes(url.protocol) ||
    url.pathname !== "/v1/voice/audio" ||
    (env.NODE_ENV === "production" && url.protocol !== "wss:") ||
    (url.protocol === "ws:" &&
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) ||
    !/^[A-Za-z0-9_-]{1,80}$/.test(redisPrefix) ||
    !Number.isInteger(accessCheckMs) ||
    accessCheckMs < 1000 ||
    accessCheckMs > 15000 ||
    !Number.isInteger(heartbeatMs) ||
    heartbeatMs < 1000 ||
    heartbeatMs > 30000
  )
    throw new Error("Invalid voice service configuration")
  return { publicUrl, redisPrefix, accessCheckMs, heartbeatMs }
}
