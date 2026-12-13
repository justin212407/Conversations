import process from "node:process"
import {
  createHealthServer,
  loadConfig,
  startService,
} from "../../dist/index.js"
const [operations, application, mode] = process.argv.slice(2)
const config = loadConfig("realtime", {
  HOST: "127.0.0.1",
  PORT: operations,
  PUBLIC_PORT: application,
  REDIS_URL: "redis://127.0.0.1:1",
  LOG_LEVEL: "info",
  SHUTDOWN_TIMEOUT_MS: "1000",
  HEALTH_TIMEOUT_MS: "10000",
})
const app = createHealthServer(config, {
  dependencies:
    mode === "operations-deadline"
      ? [
          {
            name: "redis",
            check: async () => {
              process.stdout.write("request-entered\n")
              return new Promise(() => {})
            },
          },
        ]
      : [],
  close: async () => {
    process.stdout.write("resources-closed\n")
    if (mode === "failure") throw new Error("SECRET_CLEANUP_CANARY")
  },
})
app.get("/v1/hang", async () => {
  process.stdout.write("request-entered\n")
  return new Promise(() => {})
})
await startService(app, config)
process.stdout.write("started\n")
