import assert from "node:assert/strict"
import { test } from "node:test"
import { createServer, connect } from "node:net"
import { request } from "node:http"
import { once } from "node:events"
import { loadConfig } from "../src/config.js"
import { createHealthServer } from "../src/health.js"
import { startService } from "../src/start.js"

const environment = {
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  HOST: "127.0.0.1",
  REDIS_URL: "redis://localhost:6379",
  DATABASE_URL: "postgresql://synthetic:synthetic@localhost/test",
}
async function reserve() {
  const server = createServer()
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address !== "string")
  return {
    port: address.port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
async function ports() {
  const first = await reserve(),
    second = await reserve()
  await Promise.all([first.close(), second.close()])
  return { PORT: String(first.port), PUBLIC_PORT: String(second.port) }
}
const address = (port: number) => "http://127.0.0.1:" + port
function raw(port: number, path: string, method = "GET") {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path,
        method,
        headers: {
          host: "healthcheck.railway.app",
          forwarded: "host=private",
          "x-forwarded-port": "4300",
        },
      },
      (res) => {
        let body = ""
        res.on("data", (chunk) => {
          body += chunk
        })
        res.on("end", () => resolve({ status: res.statusCode!, body }))
      }
    )
    req.on("error", reject)
    req.end()
  })
}
test("PUBLIC_PORT validates distinct ports and worker misuse without supplied values", () => {
  for (const value of ["", "0", "65536", "secret-canary", "4300"])
    assert.throws(
      () => loadConfig("api", { ...environment, PUBLIC_PORT: value }),
      (error) =>
        error instanceof Error &&
        error.message === "Invalid service configuration: PUBLIC_PORT"
    )
  assert.throws(
    () => loadConfig("worker", { ...environment, PUBLIC_PORT: "5000" }),
    /PUBLIC_PORT/
  )
  assert.equal(loadConfig("api", environment).PUBLIC_PORT, undefined)
  assert.equal(
    loadConfig("realtime", { ...environment, PUBLIC_PORT: "5000" }).PUBLIC_PORT,
    5000
  )
})
test("real sockets enforce operations identity, readiness, private metrics and upgrade fences", async (t) => {
  const config = loadConfig("api", {
    ...environment,
    ...(await ports()),
    METRICS_BEARER_TOKEN: "m".repeat(43),
  })
  let healthy = true,
    closes = 0
  const logs: string[] = []
  const app = createHealthServer(
    config,
    {
      dependencies: [
        {
          name: "redis",
          check: async () => {
            if (!healthy) throw new Error("secret-canary")
          },
        },
      ],
      close: async () => {
        closes++
      },
    },
    { write: (value) => logs.push(value) }
  )
  app.get("/v1/example", async () => ({ ok: true }))
  await startService(app, config)
  t.after(() => app.close())
  assert.equal(
    (await fetch(address(config.PUBLIC_PORT!) + "/v1/example")).status,
    200
  )
  for (const path of [
    "/health/live",
    "/health/ready",
    "/metrics",
    "/internal/realtime/check",
  ])
    assert.equal(
      (await raw(config.PUBLIC_PORT!, path + "?ticket=secret-canary")).status,
      404
    )
  for (const path of [
    "/health/live",
    "/%68ealth/live",
    "http://private/health/live",
  ])
    assert.equal((await raw(config.PUBLIC_PORT!, path)).status, 404)
  assert.equal((await raw(config.PORT, "/v1/example")).status, 404)
  assert.equal((await raw(config.PORT, "/openapi.json")).status, 404)
  assert.equal(
    (await fetch(address(config.PORT) + "/health/ready")).status,
    200
  )
  healthy = false
  assert.equal(
    (await fetch(address(config.PORT) + "/health/ready")).status,
    503
  )
  const denied = await fetch(address(config.PORT) + "/metrics")
  assert.equal(denied.status, 401)
  const scrape = await fetch(address(config.PORT) + "/metrics", {
    headers: { authorization: "Bearer " + "m".repeat(43) },
  })
  assert.equal(scrape.status, 200)
  const metrics = await scrape.text()
  assert.match(
    metrics,
    /conversations_http_requests_total\{[^}\n]*route="unmatched"[^}\n]*status_class="2xx"[^}\n]*\} 1/
  )
  assert.equal(
    (metrics.match(/^# HELP conversations_http_requests_total /gm) ?? [])
      .length,
    1
  )
  const socket = connect(config.PORT, "127.0.0.1")
  socket.write(
    "GET /v1/connect?ticket=secret-canary HTTP/1.1\r\nHost: public\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n"
  )
  let output = ""
  socket.on("data", (chunk) => {
    output += chunk
  })
  await once(socket, "close")
  assert.match(output, /^HTTP\/1.1 404/)
  assert.ok(!output.includes("secret-canary"))
  assert.ok(!logs.join("").includes("secret-canary"))
  await app.close()
  assert.equal(closes, 1)
})
for (const collision of ["public", "operations"])
  test(
    "startup rolls back both listeners/resources after " +
      collision +
      " bind failure",
    async () => {
      const occupied = await reserve()
      const free = await reserve()
      await free.close()
      const config = loadConfig("realtime", {
        ...environment,
        PORT: String(collision === "operations" ? occupied.port : free.port),
        PUBLIC_PORT: String(collision === "public" ? occupied.port : free.port),
      })
      let closes = 0
      const before = process.listenerCount("SIGTERM")
      const app = createHealthServer(config, {
        dependencies: [],
        close: async () => {
          closes++
        },
      })
      try {
        await assert.rejects(startService(app, config))
        assert.equal(closes, 1)
        assert.equal(process.listenerCount("SIGTERM"), before)
        // The port this service owned is immediately reusable; occupied peer survives.
        const probe = createServer()
        probe.listen(free.port, "127.0.0.1")
        await once(probe, "listening")
        await new Promise<void>((resolve) => probe.close(() => resolve()))
      } finally {
        await occupied.close()
        await app.close()
      }
    }
  )
test("both listeners drain in-flight requests before resources close and readiness fails closed", async () => {
  const config = loadConfig("api", {
    ...environment,
    ...(await ports()),
    HEALTH_TIMEOUT_MS: "2000",
  })
  let enteredPublic!: () => void,
    enteredOperations!: () => void,
    release!: () => void,
    stopped!: () => void
  const publicEntered = new Promise<void>((resolve) => {
    enteredPublic = resolve
  })
  const operationsEntered = new Promise<void>((resolve) => {
    enteredOperations = resolve
  })
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const intakeStopped = new Promise<void>((resolve) => {
    stopped = resolve
  })
  let closed = 0
  const app = createHealthServer(config, {
    dependencies: [
      {
        name: "redis",
        check: async () => {
          enteredOperations()
          await gate
        },
      },
    ],
    stopIntake: async () => {
      stopped()
    },
    close: async () => {
      closed++
    },
  })
  app.get("/v1/work", async () => {
    enteredPublic()
    await gate
    return { ok: true }
  })
  await startService(app, config)
  const publicResponse = fetch(address(config.PUBLIC_PORT!) + "/v1/work")
  const operationsResponse = fetch(address(config.PORT) + "/health/ready")
  await Promise.all([publicEntered, operationsEntered])
  const closing = app.close()
  await intakeStopped
  assert.equal(closed, 0)
  release()
  assert.equal((await publicResponse).status, 200)
  assert.equal((await operationsResponse).status, 503)
  await closing
  assert.equal(closed, 1)
})
test("disabled metrics remains 404 and cleanup failures do not skip remaining owners", async () => {
  const config = loadConfig("api", { ...environment, ...(await ports()) })
  let closed = 0
  const app = createHealthServer(config, {
    dependencies: [],
    stopIntake: async () => {
      throw new Error("secret-canary")
    },
    close: async () => {
      closed++
    },
  })
  await startService(app, config)
  assert.equal((await fetch(address(config.PORT) + "/metrics")).status, 404)
  await assert.rejects(app.close(), /^Error: Service cleanup failed$/)
  assert.equal(closed, 1)
})

test("a shared diagnostic owner shuts down exactly once after resource failure", async () => {
  const { Diagnostics } = await import("../src/diagnostics.js")
  const config = loadConfig("api", { ...environment, ...(await ports()) })
  const diagnostic = new Diagnostics(config)
  const shutdown = diagnostic.shutdown.bind(diagnostic)
  let stopped = 0
  diagnostic.shutdown = async () => {
    stopped++
    await shutdown()
  }
  const app = createHealthServer(
    config,
    {
      dependencies: [],
      close: async () => {
        throw new Error("secret-canary")
      },
    },
    undefined,
    diagnostic
  )
  await startService(app, config)
  await assert.rejects(app.close(), /^Error: Service cleanup failed$/)
  assert.equal(stopped, 1)
})

for (const mode of ["success", "failure", "deadline", "operations-deadline"])
  test(
    "actual split service SIGTERM reports " +
      mode +
      " and joins or times out truthfully",
    { timeout: 10000 },
    async (t) => {
      const { spawn } = await import("node:child_process")
      const { fileURLToPath } = await import("node:url")
      const allocated = await ports()
      const child = spawn(
        process.execPath,
        [
          fileURLToPath(
            new URL("fixtures/operational-service.mjs", import.meta.url)
          ),
          allocated.PORT,
          allocated.PUBLIC_PORT,
          mode,
        ],
        { env: { PATH: process.env.PATH }, stdio: ["ignore", "pipe", "pipe"] }
      )
      t.after(() => {
        if (child.exitCode === null) child.kill("SIGKILL")
      })
      let output = ""
      child.stdout.on("data", (chunk) => {
        output += chunk
      })
      child.stderr.on("data", (chunk) => {
        output += chunk
      })
      const exited = once(child, "exit")
      const wait = async (marker: string) => {
        const end = Date.now() + 5000
        while (!output.includes(marker)) {
          assert.equal(child.exitCode, null, "Child stopped before readiness")
          assert.ok(Date.now() < end, "Child readiness deadline")
          await new Promise((resolve) => setTimeout(resolve, 10))
        }
      }
      await wait("started\n")
      let pending: Promise<unknown> | undefined
      if (mode.endsWith("deadline")) {
        pending = fetch(
          address(
            Number(
              mode === "operations-deadline"
                ? allocated.PORT
                : allocated.PUBLIC_PORT
            )
          ) + (mode === "operations-deadline" ? "/health/ready" : "/v1/hang")
        ).catch(() => {})
        await wait("request-entered\n")
      }
      const began = Date.now()
      child.kill("SIGTERM")
      const [code, signal] = await exited
      assert.equal(signal, null)
      assert.equal(code, mode === "success" ? 0 : 1)
      assert.ok(Date.now() - began < 3500)
      if (mode.endsWith("deadline"))
        assert.ok(output.includes("runtime.shutdown.deadline"))
      else assert.equal(output.split("resources-closed\n").length - 1, 1)
      if (mode === "failure")
        assert.ok(output.includes("runtime.shutdown.failed"))
      assert.ok(!output.includes("SECRET_CLEANUP_CANARY"))
      await pending
      for (const port of [allocated.PORT, allocated.PUBLIC_PORT])
        await assert.rejects(fetch(address(Number(port)) + "/health/live"))
    }
  )
