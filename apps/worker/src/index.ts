import { Worker } from "bullmq"
import {
  ConversationStore,
  checkDatabaseSchema,
  createDatabasePool,
} from "@conversations/database"
import { loadTextConfig, createTextProvider } from "./text-config.js"
import { createTextRuntime } from "./text-runtime.js"
import {
  FOUNDATION_QUEUE,
  probeJobSchema,
  type ProbeJob,
  type ProbeResult,
} from "@conversations/shared"
import {
  Diagnostics,
  loadConfig,
  redisConnectionOptions,
  createResources,
  createHealthServer,
  startService,
  reportStartupFailure,
} from "@conversations/service-runtime"

async function main() {
  const config = loadConfig("worker")
  const diagnostics = new Diagnostics(config)
  let resources: ReturnType<typeof createResources> | undefined
  let postgres: ReturnType<typeof createDatabasePool> | undefined
  let text: ReturnType<typeof createTextRuntime> | undefined
  let worker: Worker<ProbeJob, ProbeResult> | undefined
  let app: ReturnType<typeof createHealthServer> | undefined
  let handedToServer = false
  try {
    const textConfig = loadTextConfig()
    const provider = createTextProvider(textConfig)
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
    if (!resources.postgres) throw new Error("Worker persistence unavailable")
    text = createTextRuntime({
      store: new ConversationStore(resources.postgres),
      diagnostics,
      redisUrl: config.REDIS_URL,
      prefix: textConfig.TEXT_QUEUE_PREFIX,
      provider,
      timeoutMs: textConfig.TEXT_GENERATION_TIMEOUT_MS,
      schemaReady: () => checkDatabaseSchema(resources!.postgres!),
    })
    worker = new Worker<ProbeJob, ProbeResult>(
      FOUNDATION_QUEUE,
      async (job) => {
        if (job.name !== "probe") throw new Error("Unsupported foundation job")
        const payload = probeJobSchema.parse(job.data)
        return { probeId: payload.probeId, service: "worker" }
      },
      {
        connection: {
          ...redisConnectionOptions(config.REDIS_URL),
          maxRetriesPerRequest: null,
        },
        concurrency: 1,
      }
    )
    worker.on("error", () => {}) // Report availability through readiness; never expose Redis credentials.
    const ownedResources = resources
    const ownedText = text
    const ownedWorker = worker
    app = createHealthServer(
      config,
      {
        stopIntake: async () => {
          await Promise.all([
            ownedWorker.pause(true),
            ownedText.worker.pause(true),
          ])
          await ownedText.stopIntake()
        },
        dependencies: [
          ...ownedResources.dependencies,
          {
            name: "schema",
            check: () => checkDatabaseSchema(ownedResources.postgres!),
          },
          { name: "generation", check: () => ownedText.check() },
          {
            name: "queue",
            check: async () => {
              if (!ownedWorker.isRunning() || ownedWorker.isPaused())
                throw new Error("Worker unavailable")
              await ownedWorker.waitUntilReady()
              await ownedWorker.getBackend().getCounts(["active"])
            },
          },
        ],
        async close() {
          try {
            await Promise.all([ownedWorker.close(true), ownedText.close()])
          } finally {
            await ownedResources.close()
          }
        },
      },
      undefined,
      diagnostics
    )
    ownedWorker.on("failed", (job) =>
      app!.log.warn({ jobId: job?.id }, "Foundation probe failed")
    )
    ownedWorker.on("completed", (job) =>
      app!.log.info({ jobId: job.id }, "Foundation probe completed")
    )
    ownedText.start()
    handedToServer = true
    await startService(app, config)
  } catch (error) {
    if (!handedToServer) {
      if (app) {
        await app.close().catch(() => {})
      } else {
        await Promise.allSettled([worker?.close(true), text?.close()])
        if (resources) await resources.close().catch(() => {})
        else await postgres?.end().catch(() => {})
      }
    }
    await diagnostics.shutdown({ flush: false }).catch(() => {})
    throw error
  }
}
main().catch(reportStartupFailure)
