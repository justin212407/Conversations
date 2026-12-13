import {
  Diagnostics,
  loadConfig,
  createResources,
  createHealthServer,
  startService,
  reportStartupFailure,
  loadRealtimeConfig,
} from "@conversations/service-runtime"
import { createGateway } from "./gateway.js"

async function main() {
  const config = loadConfig("realtime")
  const diagnostics = new Diagnostics(config)
  let resources: ReturnType<typeof createResources> | undefined
  let gateway: ReturnType<typeof createGateway> | undefined
  let handedToServer = false
  try {
    const realtimeConfig = loadRealtimeConfig()
    resources = createResources(config)
    const ownedResources = resources
    const app = createHealthServer(
      config,
      {
        ...ownedResources,
        dependencies: [
          ...ownedResources.dependencies,
          {
            name: "gateway",
            check: async () => {
              await gateway!.check()
            },
          },
        ],
        async stopIntake() {
          gateway?.stop()
        },
        async close() {
          await gateway?.close()
          await ownedResources.close()
        },
      },
      undefined,
      diagnostics
    )
    gateway = createGateway({
      server: app.server,
      redisUrl: config.REDIS_URL,
      config: realtimeConfig,
      diagnostics,
    })
    handedToServer = true
    await startService(app, config)
  } catch (error) {
    if (!handedToServer) {
      gateway?.stop()
      await Promise.allSettled([
        gateway?.close(),
        resources?.close(),
        diagnostics.shutdown(),
      ])
    }
    throw error
  }
}
main().catch(reportStartupFailure)
