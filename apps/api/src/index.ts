import {
  Diagnostics,
  loadConfig,
  createResources,
  startService,
  reportStartupFailure,
  loadRealtimeConfig,
  loadVoiceConfig,
} from "@conversations/service-runtime"
import {
  checkDatabaseSchema,
  ConversationStore,
  createDatabasePool,
} from "@conversations/database"
import { createGeminiVoiceProvider } from "@conversations/voice-provider"
import { createVoiceRelay } from "./voice.js"
import { createApi } from "./app.js"
import { loadAuthConfig } from "./auth.js"
import { createRealtimeApi, createEventRelay } from "./realtime.js"

async function main() {
  const config = loadConfig("api")
  const diagnostics = new Diagnostics(config)
  let resources: ReturnType<typeof createResources> | undefined
  let postgres: ReturnType<typeof createDatabasePool> | undefined
  let relay: ReturnType<typeof createEventRelay> | undefined
  let voice: ReturnType<typeof createVoiceRelay> | undefined
  let app: ReturnType<typeof createApi> | undefined
  let handedToServer = false
  try {
    const auth = loadAuthConfig()
    const realtimeConfig = loadRealtimeConfig()
    const voiceConfig = loadVoiceConfig()
    postgres = createDatabasePool(
      config.DATABASE_URL!,
      config.DATABASE_CA_CERT,
      {
        max: 5,
        connectionTimeoutMillis: config.HEALTH_TIMEOUT_MS,
        query_timeout: config.HEALTH_TIMEOUT_MS,
        idleTimeoutMillis: 10000,
      }
    )
    resources = createResources(config, { postgres })
    const pool = resources.postgres
    if (!pool) throw new Error("Database resource unavailable")
    resources.dependencies.push({
      name: "schema",
      check: () => checkDatabaseSchema(pool),
    })
    const store = new ConversationStore(pool)
    const realtime = createRealtimeApi({
      store,
      redis: resources.redis,
      auth,
      config: realtimeConfig,
    })
    relay = createEventRelay(store, resources.redis, diagnostics)
    voice = createVoiceRelay({
      store,
      redis: resources.redis,
      auth,
      config: voiceConfig,
      diagnostics,
      providerFactory: process.env.GOOGLE_GENERATIVE_AI_API_KEY
        ? () =>
            createGeminiVoiceProvider({
              apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY!,
            })
        : undefined,
    })
    const ownedResources = resources
    const ownedRelay = relay
    app = createApi(
      config,
      {
        ...ownedResources,
        async stopIntake() {
          ownedRelay.stop()
        },
        async close() {
          await ownedRelay.close()
          await ownedResources.close()
        },
      },
      store,
      auth,
      undefined,
      realtime,
      diagnostics,
      voice
    )
    ownedRelay.start()
    handedToServer = true
    await startService(app, config)
  } catch (error) {
    if (!handedToServer) {
      if (app) {
        await app.close().catch(() => {})
      } else {
        relay?.stop()
        await Promise.allSettled([voice?.close(), relay?.close()])
        if (resources) await resources.close().catch(() => {})
        else await postgres?.end().catch(() => {})
      }
    }
    await diagnostics.shutdown({ flush: false }).catch(() => {})
    throw error
  }
}
main().catch(reportStartupFailure)
