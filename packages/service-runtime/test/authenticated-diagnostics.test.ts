import assert from "node:assert/strict"
import { test } from "node:test"
import { createServer, type IncomingMessage } from "node:http"
import { createServer as createHttpsServer } from "node:https"
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { Counter } from "@prometheus-io/client"
import { loadConfig } from "../src/config.js"
import { Diagnostics } from "../src/diagnostics.js"
import { createHealthServer } from "../src/health.js"
import { resolverEnvironment } from "../src/diagnostic-lookup.js"
import {
  privateRunDirectory,
  run,
  childEnvironment,
} from "../../../scripts/regression/runtime.mjs"

const baseEnv = {
  NODE_ENV: "test",
  REDIS_URL: "redis://127.0.0.1:6379",
  DATABASE_URL: "postgresql://test:test@127.0.0.1/test",
  LOG_LEVEL: "info",
  TRACE_SAMPLE_RATIO: "1",
}

const prodEnv = {
  ...baseEnv,
  NODE_ENV: "production",
}

const authCanary = "DIAG_AUTH_SECRET_CANARY_70"
const bodyCanary = "DIAG_RECEIVER_BODY_CANARY_70"
const ambientCanary = "DIAG_AMBIENT_HEADER_CANARY_70"

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => resolve(Buffer.concat(chunks)))
    request.on("error", reject)
  })
}

async function listen(server: ReturnType<typeof createServer>) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (!address || typeof address === "string")
    throw new Error("Missing listener address")
  return address.port
}

async function closeServer(server: ReturnType<typeof createServer>) {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
}

test("authenticated diagnostics config validates endpoints, interval, auth syntax and shared origin without leaking values", () => {
  // Defaults off with 30s default interval
  const defaults = loadConfig("api", baseEnv)
  assert.equal(defaults.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT, undefined)
  assert.equal(defaults.OTEL_EXPORTER_OTLP_METRICS_INTERVAL_SECONDS, 30)
  assert.equal(defaults.OBSERVABILITY_OTLP_AUTHORIZATION, undefined)

  // Valid shared origin + Basic / Bearer up to 2048 chars
  const maxBearer = "Bearer " + "a".repeat(2048 - "Bearer ".length)
  assert.equal(maxBearer.length, 2048)
  const validShared = loadConfig("api", {
    ...prodEnv,
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://otlp.example/v1/traces",
    OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: "https://otlp.example/v1/metrics",
    OTEL_EXPORTER_OTLP_METRICS_INTERVAL_SECONDS: "1",
    OBSERVABILITY_OTLP_AUTHORIZATION: maxBearer,
  })
  assert.equal(
    validShared.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT,
    "https://otlp.example/v1/metrics"
  )
  assert.equal(validShared.OTEL_EXPORTER_OTLP_METRICS_INTERVAL_SECONDS, 1)
  assert.equal(validShared.OBSERVABILITY_OTLP_AUTHORIZATION, maxBearer)

  const validBasic = loadConfig("worker", {
    ...prodEnv,
    OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: "https://otlp.example/v1/metrics",
    OTEL_EXPORTER_OTLP_METRICS_INTERVAL_SECONDS: "300",
    OBSERVABILITY_OTLP_AUTHORIZATION: "Basic dXNlcjpwYXNz",
  })
  assert.equal(validBasic.OTEL_EXPORTER_OTLP_METRICS_INTERVAL_SECONDS, 300)

  // Distinct origins allowed with distinct signal-specific credentials
  const distinctValid = loadConfig("api", {
    ...prodEnv,
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://traces.example/v1/traces",
    OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: "https://metrics.example/v1/metrics",
    OBSERVABILITY_OTLP_TRACES_AUTHORIZATION: "Bearer trace-token",
    OBSERVABILITY_OTLP_METRICS_AUTHORIZATION: "Basic bWV0cmljczpwYXNz",
  })
  assert.equal(
    distinctValid.OBSERVABILITY_OTLP_TRACES_AUTHORIZATION,
    "Bearer trace-token"
  )

  // Invalid credential without any endpoint
  assert.throws(
    () =>
      loadConfig("api", {
        ...prodEnv,
        OBSERVABILITY_OTLP_AUTHORIZATION: "Bearer " + authCanary,
      }),
    (error: unknown) =>
      error instanceof Error &&
      error.message ===
        "Invalid service configuration: OBSERVABILITY_OTLP_AUTHORIZATION" &&
      !error.message.includes(authCanary)
  )

  // Orphan signal-specific credentials without matching endpoints must fail
  assert.throws(
    () =>
      loadConfig("api", {
        ...prodEnv,
        OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
          "https://metrics.example/v1/metrics",
        OBSERVABILITY_OTLP_TRACES_AUTHORIZATION: "Bearer " + authCanary,
      }),
    (error: unknown) =>
      error instanceof Error &&
      error.message ===
        "Invalid service configuration: OBSERVABILITY_OTLP_TRACES_AUTHORIZATION" &&
      !error.message.includes(authCanary)
  )
  assert.throws(
    () =>
      loadConfig("api", {
        ...prodEnv,
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://traces.example/v1/traces",
        OBSERVABILITY_OTLP_METRICS_AUTHORIZATION: "Bearer " + authCanary,
      }),
    (error: unknown) =>
      error instanceof Error &&
      error.message ===
        "Invalid service configuration: OBSERVABILITY_OTLP_METRICS_AUTHORIZATION" &&
      !error.message.includes(authCanary)
  )
  // Unused shared credential when both configured signals have explicit overrides must fail
  assert.throws(
    () =>
      loadConfig("api", {
        ...prodEnv,
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://otlp.example/v1/traces",
        OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: "https://otlp.example/v1/metrics",
        OBSERVABILITY_OTLP_AUTHORIZATION: "Bearer " + authCanary,
        OBSERVABILITY_OTLP_TRACES_AUTHORIZATION: "Bearer trace-only",
        OBSERVABILITY_OTLP_METRICS_AUTHORIZATION: "Bearer metrics-only",
      }),
    (error: unknown) =>
      error instanceof Error &&
      error.message ===
        "Invalid service configuration: OBSERVABILITY_OTLP_AUTHORIZATION" &&
      !error.message.includes(authCanary)
  )

  // Shared credential with mismatched origins must fail
  assert.throws(
    () =>
      loadConfig("api", {
        ...prodEnv,
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://traces.example/v1/traces",
        OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
          "https://metrics.example/v1/metrics",
        OBSERVABILITY_OTLP_AUTHORIZATION: "Bearer " + authCanary,
      }),
    (error: unknown) =>
      error instanceof Error &&
      error.message ===
        "Invalid service configuration: OBSERVABILITY_OTLP_AUTHORIZATION" &&
      !error.message.includes(authCanary)
  )

  // Invalid auth shapes, controls, non-ASCII, >2048 chars
  const badAuths = [
    " ",
    "Basic ",
    "Bearer ",
    "Basic user:pass",
    "Token " + authCanary,
    "basic dXNlcjpwYXNz",
    " Bearer " + authCanary,
    "Bearer " + authCanary + " ",
    "Bearer " + authCanary + "\n",
    "Bearer " + authCanary + "\r",
    "Bearer " + authCanary + "\t",
    "Bearer " + authCanary + "\u0000",
    "Bearer " + authCanary + "é",
    "Bearer " + "a".repeat(2049 - "Bearer ".length),
  ]
  for (const bad of badAuths) {
    assert.throws(
      () =>
        loadConfig("api", {
          ...prodEnv,
          OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://otlp.example/v1/traces",
          OBSERVABILITY_OTLP_AUTHORIZATION: bad,
        }),
      (error: unknown) =>
        error instanceof Error &&
        error.message.includes("OBSERVABILITY_OTLP_AUTHORIZATION") &&
        !error.message.includes(authCanary) &&
        (bad.trim().length === 0 || !error.message.includes(bad))
    )
  }

  // Invalid metrics endpoints (production HTTP without flag, raw syntax errors)
  for (const endpoint of [
    "http://collector:4318/v1/metrics",
    "https://u:" + authCanary + "@collector/v1/metrics",
    "https://collector/v1/metrics?token=" + authCanary,
    "https://collector/v1/metrics#frag",
    " https://collector/v1/metrics",
  ]) {
    assert.throws(
      () =>
        loadConfig("worker", {
          ...prodEnv,
          OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: endpoint,
        }),
      (error: unknown) =>
        error instanceof Error &&
        error.message ===
          "Invalid service configuration: OTEL_EXPORTER_OTLP_METRICS_ENDPOINT" &&
        !error.message.includes(authCanary)
    )
  }

  // Explicit private HTTP flag allows internal metrics HTTP in production
  assert.equal(
    loadConfig("worker", {
      ...prodEnv,
      OBSERVABILITY_ALLOW_PRIVATE_HTTP: "true",
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: "http://collector:4318/v1/metrics",
    }).OTEL_EXPORTER_OTLP_METRICS_ENDPOINT,
    "http://collector:4318/v1/metrics"
  )

  // Invalid metrics intervals
  for (const interval of ["0", "301", "-5", "1.5", "abc", " 30 "]) {
    assert.throws(
      () =>
        loadConfig("api", {
          ...baseEnv,
          OTEL_EXPORTER_OTLP_METRICS_INTERVAL_SECONDS: interval,
        }),
      (error: unknown) =>
        error instanceof Error &&
        error.message.includes("OTEL_EXPORTER_OTLP_METRICS_INTERVAL_SECONDS")
    )
  }

  // DNS lookup child environment never inherits diagnostic authorization
  const childEnv = resolverEnvironment({
    PATH: "/usr/bin",
    OBSERVABILITY_OTLP_AUTHORIZATION: "Bearer " + authCanary,
    OBSERVABILITY_OTLP_TRACES_AUTHORIZATION: "Bearer " + authCanary,
    OBSERVABILITY_OTLP_METRICS_AUTHORIZATION: "Bearer " + authCanary,
    OTEL_EXPORTER_OTLP_HEADERS: "authorization=Bearer " + ambientCanary,
  })
  assert.deepEqual(childEnv, { PATH: "/usr/bin" })
})

test("authenticated traces and metrics exclude ambient OTLP headers and never follow cross-origin redirects", async (t) => {
  const previousHeaders = {
    OTEL_EXPORTER_OTLP_HEADERS: process.env.OTEL_EXPORTER_OTLP_HEADERS,
    OTEL_EXPORTER_OTLP_TRACES_HEADERS:
      process.env.OTEL_EXPORTER_OTLP_TRACES_HEADERS,
    OTEL_EXPORTER_OTLP_METRICS_HEADERS:
      process.env.OTEL_EXPORTER_OTLP_METRICS_HEADERS,
  }
  process.env.OTEL_EXPORTER_OTLP_HEADERS =
    "x-ambient=" + ambientCanary + ",authorization=Bearer " + ambientCanary
  process.env.OTEL_EXPORTER_OTLP_TRACES_HEADERS =
    "x-trace-ambient=" + ambientCanary
  process.env.OTEL_EXPORTER_OTLP_METRICS_HEADERS =
    "x-metric-ambient=" + ambientCanary
  t.after(() => {
    for (const [k, v] of Object.entries(previousHeaders)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })

  const received: Array<{
    path: string
    headers: Record<string, string | string[] | undefined>
    body: unknown
  }> = []
  const receiverA = createServer(async (req, res) => {
    const raw = await readBody(req)
    received.push({
      path: req.url ?? "",
      headers: { ...req.headers },
      body: raw.length ? JSON.parse(raw.toString("utf8")) : undefined,
    })
    res.writeHead(200, { "content-type": "application/json" })
    res.end("{}")
  })
  const portA = await listen(receiverA)
  t.after(() => closeServer(receiverA))

  const explicitAuth = "Basic dXNlcjpzZWNyZXQ="
  const diag = new Diagnostics(
    loadConfig("api", {
      ...baseEnv,
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:
        "http://127.0.0.1:" + portA + "/v1/traces",
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
        "http://127.0.0.1:" + portA + "/v1/metrics",
      OBSERVABILITY_OTLP_AUTHORIZATION: explicitAuth,
    }),
    { stream: { write() {} } }
  )
  await diag.run("command.admit", {}, async () => {})
  await diag.shutdown()

  const traceReq = received.find((r) => r.path === "/v1/traces")
  const metricReq = received.find((r) => r.path === "/v1/metrics")
  assert.ok(traceReq, "expected trace export")
  assert.ok(metricReq, "expected metric export")
  for (const item of [traceReq, metricReq]) {
    assert.equal(item.headers.authorization, explicitAuth)
    const serializedHeaders = JSON.stringify(item.headers)
    assert.ok(!serializedHeaders.includes(ambientCanary))
    assert.equal(item.headers["x-ambient"], undefined)
    assert.equal(item.headers["x-trace-ambient"], undefined)
    assert.equal(item.headers["x-metric-ambient"], undefined)
  }

  // Unauthenticated export must also send zero ambient headers and no Authorization
  received.length = 0
  const unauthDiag = new Diagnostics(
    loadConfig("api", {
      ...baseEnv,
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:
        "http://127.0.0.1:" + portA + "/v1/traces",
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
        "http://127.0.0.1:" + portA + "/v1/metrics",
    }),
    { stream: { write() {} } }
  )
  await unauthDiag.run("command.admit", {}, async () => {})
  await unauthDiag.shutdown()
  assert.ok(received.length >= 2)
  for (const item of received) {
    assert.equal(item.headers.authorization, undefined)
    assert.ok(!JSON.stringify(item.headers).includes(ambientCanary))
  }

  // Redirect origin boundary: server 1 redirects 307 to server 2 on different port/origin
  let targetHits = 0
  const redirectTarget = createServer((req, res) => {
    targetHits++
    req.resume()
    res.end()
  })
  const targetPort = await listen(redirectTarget)
  t.after(() => closeServer(redirectTarget))

  let redirectorHits = 0
  const redirector = createServer((req, res) => {
    redirectorHits++
    req.resume()
    res.writeHead(307, {
      location: "http://127.0.0.1:" + targetPort + (req.url ?? "/"),
    })
    res.end()
  })
  const redirectorPort = await listen(redirector)
  t.after(() => closeServer(redirector))

  const redirectDiag = new Diagnostics(
    loadConfig("api", {
      ...baseEnv,
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:
        "http://127.0.0.1:" + redirectorPort + "/v1/traces",
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
        "http://127.0.0.1:" + redirectorPort + "/v1/metrics",
      OBSERVABILITY_OTLP_AUTHORIZATION: "Bearer " + authCanary,
    }),
    { stream: { write() {} } }
  )
  await redirectDiag.run("command.admit", {}, async () => {})
  await redirectDiag.shutdown()

  assert.ok(redirectorHits >= 2)
  assert.equal(targetHits, 0)

  // Signal-specific credentials send distinct auth headers to distinct origins
  const traceAuthSeen: Array<string | undefined> = []
  const metricAuthSeen: Array<string | undefined> = []
  const traceServer = createServer((req, res) => {
    traceAuthSeen.push(req.headers.authorization)
    req.resume()
    res.writeHead(200)
    res.end("{}")
  })
  const metricServer = createServer((req, res) => {
    metricAuthSeen.push(req.headers.authorization)
    req.resume()
    res.writeHead(200)
    res.end("{}")
  })
  const tracePort = await listen(traceServer)
  const metricPort = await listen(metricServer)
  t.after(() => closeServer(traceServer))
  t.after(() => closeServer(metricServer))

  const splitAuthDiag = new Diagnostics(
    loadConfig("api", {
      ...baseEnv,
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:
        "http://127.0.0.1:" + tracePort + "/v1/traces",
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
        "http://127.0.0.1:" + metricPort + "/v1/metrics",
      OBSERVABILITY_OTLP_TRACES_AUTHORIZATION: "Bearer trace-secret-only",
      OBSERVABILITY_OTLP_METRICS_AUTHORIZATION: "Basic bWV0cmljczpzZWNyZXQ=",
    }),
    { stream: { write() {} } }
  )
  await splitAuthDiag.run("command.admit", {}, async () => {})
  await splitAuthDiag.shutdown()
  assert.deepEqual(traceAuthSeen, ["Bearer trace-secret-only"])
  assert.deepEqual(metricAuthSeen, ["Basic bWV0cmljczpzZWNyZXQ="])
})

test("closed five-family OTLP metrics projection preserves semantics, buckets, reset identity and excludes unknown registry metrics", async (t) => {
  type OtlpMetric = {
    name: string
    unit?: string
    sum?: {
      aggregationTemporality: number
      isMonotonic: boolean
      dataPoints: Array<{
        attributes: Array<{ key: string; value: { stringValue?: string } }>
        startTimeUnixNano: string
        timeUnixNano: string
        asDouble?: number
        asInt?: number
      }>
    }
    gauge?: {
      dataPoints: Array<{
        attributes: Array<{ key: string; value: { stringValue?: string } }>
        timeUnixNano: string
        asDouble?: number
      }>
    }
    histogram?: {
      aggregationTemporality: number
      dataPoints: Array<{
        attributes: Array<{ key: string; value: { stringValue?: string } }>
        startTimeUnixNano: string
        timeUnixNano: string
        count: number
        sum: number
        explicitBounds: number[]
        bucketCounts: number[]
      }>
    }
  }
  type OtlpPayload = {
    resourceMetrics: Array<{
      resource: {
        attributes: Array<{ key: string; value: { stringValue?: string } }>
      }
      scopeMetrics: Array<{ metrics: OtlpMetric[] }>
    }>
  }

  const payloads: OtlpPayload[] = []
  const receiver = createServer(async (req, res) => {
    const raw = await readBody(req)
    payloads.push(JSON.parse(raw.toString("utf8")) as OtlpPayload)
    res.writeHead(200)
    res.end("{}")
  })
  const port = await listen(receiver)
  t.after(() => closeServer(receiver))

  // 1. Empty activity emits only active_connections = 0
  const emptyDiag = new Diagnostics(
    loadConfig("realtime", {
      ...baseEnv,
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
        "http://127.0.0.1:" + port + "/v1/metrics",
    }),
    { stream: { write() {} } }
  )
  await emptyDiag.shutdown()
  assert.equal(payloads.length, 1)
  const emptyMetrics = payloads[0]!.resourceMetrics[0]!.scopeMetrics[0]!.metrics
  assert.deepEqual(
    emptyMetrics.map((m) => m.name),
    ["conversations_active_connections"]
  )
  assert.equal(emptyMetrics[0]!.gauge?.dataPoints[0]?.asDouble, 0)

  // 2. Populated 5 families, unknown registry addition, multiple increments & reset identity
  payloads.length = 0
  const diag = new Diagnostics(
    loadConfig("api", {
      ...baseEnv,
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
        "http://127.0.0.1:" + port + "/v1/metrics",
    }),
    { stream: { write() {} }, metricsIntervalMs: 80 }
  )
  // Register an arbitrary rogue metric directly on diag.registry
  const rogue = new Counter({
    name: "rogue_unowned_secret_total",
    help: "Must never be exported",
    labelNames: ["secret_label"],
    registers: [diag.registry],
  })
  rogue.inc({ secret_label: bodyCanary }, 42)

  diag.count("command.admit", "success", "none")
  diag.http("/v1/conversations", "POST", 202, 0.02)
  diag.http("/v1/conversations", "POST", 202, 0.4)
  diag.connection(1)

  // Wait for first periodic snapshot
  await delay(130)
  // Increment further without reset -> same startTimeUnixNano, cumulative count increases
  diag.count("command.admit", "success", "none")
  diag.count("command.admit", "success", "none")
  await diag.run("job.publish", {}, async () => {})
  await delay(130)

  // Verify private Prometheus scrape is untouched and not mutated by export
  const promText = await diag.registry.metrics()
  assert.match(
    promText,
    /conversations_operations_total\{stage="command\.admit",outcome="success",failure_code="none",service="api"\} 3/
  )

  // Reset registry in-process and record fresh increment -> startTimeUnixNano must advance
  diag.registry.resetMetrics()
  diag.count("command.admit", "success", "none")
  await diag.shutdown()

  assert.ok(payloads.length >= 3, "expected at least 3 snapshots")
  const allSerialized = JSON.stringify(payloads)
  assert.ok(!allSerialized.includes("rogue_unowned_secret_total"))
  assert.ok(!allSerialized.includes(bodyCanary))

  const findMetric = (payload: OtlpPayload, name: string) =>
    payload.resourceMetrics[0]!.scopeMetrics[0]!.metrics.find(
      (m) => m.name === name
    )
  const attrMap = (
    attrs: Array<{ key: string; value: { stringValue?: string } }>
  ) => Object.fromEntries(attrs.map((a) => [a.key, a.value.stringValue]))

  // Snapshot 1: command.admit count = 1, HTTP histogram has 2 samples (0.02s and 0.4s)
  const firstOps = findMetric(payloads[0]!, "conversations_operations_total")!
  assert.equal(firstOps.sum?.aggregationTemporality, 2) // CUMULATIVE
  assert.equal(firstOps.sum?.isMonotonic, true)
  const firstPoint = firstOps.sum!.dataPoints.find(
    (dp) => attrMap(dp.attributes).stage === "command.admit"
  )!
  assert.equal(firstPoint.asDouble, 1)
  assert.deepEqual(attrMap(firstPoint.attributes), {
    service: "api",
    stage: "command.admit",
    outcome: "success",
    failure_code: "none",
  })

  // HTTP histogram semantics: buckets [0.005, 0.025, 0.1, 0.5, 2, 10]
  // 0.02 falls in (0.005, 0.025] -> index 1; 0.4 falls in (0.1, 0.5] -> index 3
  const httpHist = findMetric(
    payloads[0]!,
    "conversations_http_request_duration_seconds"
  )!
  assert.equal(httpHist.unit, "s")
  assert.equal(httpHist.histogram?.aggregationTemporality, 2)
  const hp = httpHist.histogram!.dataPoints[0]!
  assert.deepEqual(hp.explicitBounds, [0.005, 0.025, 0.1, 0.5, 2, 10])
  assert.deepEqual(hp.bucketCounts, [0, 1, 0, 1, 0, 0, 0])
  assert.equal(hp.count, 2)
  assert.ok(Math.abs(hp.sum - 0.42) < 1e-9)

  // Snapshot 2 (before reset): cumulative count = 3 with SAME startTimeUnixNano
  const beforeReset = payloads.find((p) => {
    const ops = findMetric(p, "conversations_operations_total")
    return ops?.sum?.dataPoints.some(
      (dp) =>
        attrMap(dp.attributes).stage === "command.admit" && dp.asDouble === 3
    )
  })!
  assert.ok(beforeReset, "expected cumulative snapshot with count 3")
  const beforeResetPoint = findMetric(
    beforeReset,
    "conversations_operations_total"
  )!.sum!.dataPoints.find(
    (dp) => attrMap(dp.attributes).stage === "command.admit"
  )!
  assert.equal(beforeResetPoint.startTimeUnixNano, firstPoint.startTimeUnixNano)
  assert.ok(
    BigInt(beforeResetPoint.timeUnixNano) >= BigInt(firstPoint.timeUnixNano)
  )

  // Final snapshot (after reset): count = 1 with STRICTLY NEWER startTimeUnixNano
  const afterResetPoint = findMetric(
    payloads.at(-1)!,
    "conversations_operations_total"
  )!.sum!.dataPoints.find(
    (dp) => attrMap(dp.attributes).stage === "command.admit"
  )!
  assert.equal(afterResetPoint.asDouble, 1)
  assert.ok(
    BigInt(afterResetPoint.startTimeUnixNano) >
      BigInt(firstPoint.startTimeUnixNano)
  )

  // Verify conversations_operation_duration_seconds histogram family semantics
  const opHistPayload = payloads.find((p) =>
    Boolean(findMetric(p, "conversations_operation_duration_seconds"))
  )!
  assert.ok(opHistPayload, "expected operation duration histogram in OTLP")
  const opHist = findMetric(
    opHistPayload,
    "conversations_operation_duration_seconds"
  )!
  assert.equal(opHist.unit, "s")
  assert.equal(opHist.histogram?.aggregationTemporality, 2)
  const opHistPoint = opHist.histogram!.dataPoints.find(
    (dp) => attrMap(dp.attributes).stage === "job.publish"
  )!
  assert.deepEqual(attrMap(opHistPoint.attributes), {
    service: "api",
    stage: "job.publish",
    outcome: "success",
  })
  assert.deepEqual(
    opHistPoint.explicitBounds,
    [0.01, 0.05, 0.25, 1, 5, 15, 60, 120]
  )
  assert.equal(opHistPoint.count, 1)
  assert.equal(
    opHistPoint.bucketCounts.reduce((a, b) => a + b, 0),
    1
  )
  assert.ok(opHistPoint.sum >= 0)

  // Histogram reset detection when count is unchanged (count=1, sum=5.0 -> reset -> count=1, sum=0.02)
  payloads.length = 0
  const histResetDiag = new Diagnostics(
    loadConfig("api", {
      ...baseEnv,
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
        "http://127.0.0.1:" + port + "/v1/metrics",
    }),
    { stream: { write() {} }, metricsIntervalMs: 60 }
  )
  histResetDiag.http("/v1/me", "GET", 200, 5.0)
  await delay(100)
  histResetDiag.registry.resetMetrics()
  histResetDiag.http("/v1/me", "GET", 200, 0.02)
  await histResetDiag.shutdown()
  assert.ok(payloads.length >= 2)
  const firstHistReset = findMetric(
    payloads[0]!,
    "conversations_http_request_duration_seconds"
  )!.histogram!.dataPoints[0]!
  const finalHistReset = findMetric(
    payloads.at(-1)!,
    "conversations_http_request_duration_seconds"
  )!.histogram!.dataPoints[0]!
  assert.equal(firstHistReset.count, 1)
  assert.equal(finalHistReset.count, 1)
  assert.ok(finalHistReset.sum < firstHistReset.sum)
  assert.ok(
    BigInt(finalHistReset.startTimeUnixNano) >
      BigInt(firstHistReset.startTimeUnixNano)
  )
})

test("metrics export enforces 1 in-flight + 1 replaceable pending snapshot, drops >2000 points, and isolates 401/429 failures", async (t) => {
  // 1. Backpressure: hold first request open while triggering two more ticks
  let inFlightNow = 0
  let maxConcurrent = 0
  let releaseFirst: () => void = () => {}
  let firstArrivedResolve: () => void = () => {}
  const firstArrived = new Promise<void>((resolve) => {
    firstArrivedResolve = resolve
  })
  const firstHold = new Promise<void>((resolve) => {
    releaseFirst = resolve
  })
  const countsSeen: number[] = []
  const slowReceiver = createServer(async (req, res) => {
    inFlightNow++
    maxConcurrent = Math.max(maxConcurrent, inFlightNow)
    const raw = await readBody(req)
    const parsed = JSON.parse(raw.toString("utf8"))
    const ops = parsed.resourceMetrics[0].scopeMetrics[0].metrics.find(
      (m: { name: string }) => m.name === "conversations_operations_total"
    )
    if (ops) countsSeen.push(ops.sum.dataPoints[0].asDouble)
    if (countsSeen.length === 1) {
      firstArrivedResolve()
      await firstHold
    }
    inFlightNow--
    res.writeHead(200)
    res.end("{}")
  })
  const slowPort = await listen(slowReceiver)
  t.after(() => closeServer(slowReceiver))

  const backpressureDiag = new Diagnostics(
    loadConfig("api", {
      ...baseEnv,
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
        "http://127.0.0.1:" + slowPort + "/v1/metrics",
    }),
    { stream: { write() {} }, metricsIntervalMs: 50 }
  )
  backpressureDiag.count("command.admit", "success", "none") // value = 1
  await firstArrived
  backpressureDiag.count("command.admit", "success", "none") // value = 2 (will be pending)
  await delay(65)
  backpressureDiag.count("command.admit", "success", "none") // value = 3 (supersedes 2)
  await delay(65)
  releaseFirst()
  await delay(120)
  await backpressureDiag.shutdown()

  assert.equal(maxConcurrent, 1)
  assert.equal(countsSeen[0], 1)
  assert.equal(countsSeen.at(-1), 3)
  assert.ok(
    !countsSeen.includes(2),
    "intermediate snapshot 2 should have been superseded"
  )

  // 2. 401/429 with secret body canary does not leak or degrade health/durable work
  let errorHits = 0
  const errorReceiver = createServer((req, res) => {
    errorHits++
    req.resume()
    const status = errorHits % 2 === 1 ? 401 : 429
    res.writeHead(status, { "content-type": "text/plain" })
    res.end("Denied: " + bodyCanary)
  })
  const errorPort = await listen(errorReceiver)
  t.after(() => closeServer(errorReceiver))

  const logs: string[] = []
  const errorDiag = new Diagnostics(
    loadConfig("api", {
      ...baseEnv,
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:
        "http://127.0.0.1:" + errorPort + "/v1/traces",
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
        "http://127.0.0.1:" + errorPort + "/v1/metrics",
      OBSERVABILITY_OTLP_AUTHORIZATION: "Bearer " + authCanary,
    }),
    {
      stream: {
        write(line) {
          logs.push(line)
        },
      },
      metricsIntervalMs: 60,
    }
  )
  const app = createHealthServer(
    errorDiag.config,
    { dependencies: [], close: async () => {} },
    undefined,
    errorDiag
  )
  const ready = await app.inject("/health/ready")
  assert.equal(ready.statusCode, 200)
  const outcome = await errorDiag.run("command.admit", {}, async () => "ok")
  assert.equal(outcome, "ok")
  await delay(150)
  await app.close()

  assert.ok(errorHits >= 2)
  const allLogs = logs.join("")
  assert.ok(!allLogs.includes(bodyCanary))
  assert.ok(!allLogs.includes(authCanary))
})

test("metrics export drops snapshots exceeding 2000 data points without sending", async (t) => {
  let requests = 0
  const receiver = createServer((req, res) => {
    requests++
    req.resume()
    res.writeHead(200)
    res.end("{}")
  })
  const port = await listen(receiver)
  t.after(() => closeServer(receiver))

  const diag = new Diagnostics(
    loadConfig("api", {
      ...baseEnv,
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
        "http://127.0.0.1:" + port + "/v1/metrics",
    }),
    { stream: { write() {} } }
  )
  // Populate more than 2000 real allowlisted operation and HTTP series.
  const allStages = [
    "http",
    "command.admit",
    "job.publish",
    "job.execute",
    "provider.generate",
    "provider.transcribe",
    "operation.finalize",
    "event.publish",
    "event.deliver",
    "socket.connect",
    "socket.subscribe",
    "socket.close",
    "runtime.recover",
    "voice.admit",
    "voice.transcribe",
    "voice.commit_user",
    "voice.finalize",
    "voice.end",
    "voice.activity",
    "voice.playback",
  ] as const
  const allOutcomes = ["success", "failed", "ignored"] as const
  const allFailures = [
    "none",
    "dependency_unavailable",
    "invalid_input",
    "unauthorized",
    "inaccessible",
    "conflict",
    "provider_unavailable",
    "provider_error",
    "timeout",
    "context_limit",
    "output_limit",
    "interrupted",
    "expired",
    "ignored",
    "heartbeat",
    "redis_interruption",
    "buffer_limit",
    "client_closed",
    "shutdown",
    "protocol",
  ] as const
  for (const stage of allStages)
    for (const outcome of allOutcomes)
      for (const failure of allFailures) diag.count(stage, outcome, failure)

  const allRoutes = [
    "/v1/me",
    "/v1/conversations",
    "/v1/conversations/:id",
    "/v1/conversations/:id/messages",
    "/v1/conversations/:id/operations/:operationId/retry",
    "/v1/conversations/:id/snapshot",
    "/v1/realtime-tickets",
    "/v1/conversations/:id/voice-sessions",
    "/v1/conversations/:id/voice-sessions/:sessionId",
    "/v1/conversations/:id/voice-sessions/:sessionId/audio-ticket",
    "/v1/conversations/:id/voice-sessions/:sessionId/end",
    "/v1/voice/audio",
    "/internal/realtime/redeem",
    "/internal/realtime/check",
    "/internal/realtime/release",
    "/openapi.json",
    "/health/live",
    "/health/ready",
    "unmatched",
  ]
  const allMethods = [
    "GET",
    "HEAD",
    "POST",
    "PATCH",
    "DELETE",
    "OPTIONS",
    "OTHER",
  ]
  const allStatuses = [100, 200, 300, 400, 500, 999]
  for (const route of allRoutes)
    for (const method of allMethods)
      for (const status of allStatuses) diag.http(route, method, status, 0.01)

  await diag.shutdown()
  assert.equal(requests, 0)
})

test(
  "metrics signal preserves signal-specific TLS precedence over generic OTLP TLS env",
  { timeout: 15000 },
  async (t) => {
    const owned = await privateRunDirectory()
    t.after(() => owned.remove())
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        join(owned.directory, "key.pem"),
        "-out",
        join(owned.directory, "cert.pem"),
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-addext",
        "subjectAltName=DNS:localhost",
      ],
      { stdio: "ignore" }
    )
    const key = await readFile(join(owned.directory, "key.pem"))
    const cert = await readFile(join(owned.directory, "cert.pem"))
    let requests = 0
    const server = createHttpsServer({ key, cert }, (req, res) => {
      requests++
      req.resume()
      res.writeHead(200)
      res.end("{}")
    })
    t.after(() =>
      closeServer(server as unknown as ReturnType<typeof createServer>)
    )
    const port = await listen(
      server as unknown as ReturnType<typeof createServer>
    )

    // Specific metrics cert overrides missing generic cert
    const ok = await run(
      process.execPath,
      [
        "-e",
        `import { Diagnostics, loadConfig } from ${JSON.stringify(new URL("../dist/index.js", import.meta.url).href)};
       const d = new Diagnostics(loadConfig("api", { NODE_ENV: "production", REDIS_URL: "redis://127.0.0.1:1", DATABASE_URL: "postgresql://t:t@127.0.0.1/t", LOG_LEVEL: "silent", OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: process.argv[1] }));
       await d.shutdown();`,
        "https://localhost:" + port + "/v1/metrics",
      ],
      {
        cwd: owned.directory,
        env: {
          ...childEnvironment(),
          OTEL_EXPORTER_OTLP_CERTIFICATE: "missing-generic.pem",
          OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE: "cert.pem",
        },
        stage: "metrics-tls-specific",
        timeoutMs: 5000,
      }
    )
    assert.equal(ok.code, 0)
    assert.equal(requests, 1)

    // Missing specific metrics cert must NOT fall back to generic cert
    const blocked = await run(
      process.execPath,
      [
        "-e",
        `import { Diagnostics, loadConfig } from ${JSON.stringify(new URL("../dist/index.js", import.meta.url).href)};
       const d = new Diagnostics(loadConfig("api", { NODE_ENV: "production", REDIS_URL: "redis://127.0.0.1:1", DATABASE_URL: "postgresql://t:t@127.0.0.1/t", LOG_LEVEL: "silent", OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: process.argv[1] }));
       await d.shutdown();`,
        "https://localhost:" + port + "/v1/metrics",
      ],
      {
        cwd: owned.directory,
        env: {
          ...childEnvironment(),
          OTEL_EXPORTER_OTLP_CERTIFICATE: "cert.pem",
          OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE: "missing-specific.pem",
        },
        stage: "metrics-tls-specific-missing",
        timeoutMs: 5000,
      }
    )
    assert.equal(blocked.code, 0)
    assert.equal(requests, 1)
  }
)

test(
  "metrics export drops oversized payloads (>256 KiB), preserves restart reset identity, shares one lookup owner, and cleans up on startup failure",
  { timeout: 15000 },
  async (t) => {
    // 1. Real >256 KiB payload cap (fewer than 2000 data points, >256 KiB JSON bytes)
    let oversizedRequests = 0
    const receiver = createServer((req, res) => {
      oversizedRequests++
      req.resume()
      res.writeHead(200)
      res.end("{}")
    })
    const port = await listen(receiver)
    t.after(() => closeServer(receiver))

    const byteCapDiag = new Diagnostics(
      loadConfig("api", {
        ...baseEnv,
        OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
          "http://127.0.0.1:" + port + "/v1/metrics",
      }),
      { stream: { write() {} } }
    )
    // Populate ~800 real allowlisted series (under 2000 data points, >256 KiB serialized JSON)
    const routesSample = [
      "/v1/me",
      "/v1/conversations",
      "/v1/conversations/:id",
      "/v1/conversations/:id/messages",
      "/v1/conversations/:id/operations/:operationId/retry",
      "/v1/conversations/:id/snapshot",
      "/v1/realtime-tickets",
      "/v1/conversations/:id/voice-sessions",
      "/v1/conversations/:id/voice-sessions/:sessionId",
      "/v1/conversations/:id/voice-sessions/:sessionId/audio-ticket",
      "/v1/conversations/:id/voice-sessions/:sessionId/end",
      "/v1/voice/audio",
      "/internal/realtime/redeem",
      "/internal/realtime/check",
      "/internal/realtime/release",
      "/openapi.json",
    ]
    const methodsSample = ["GET", "HEAD", "POST", "PATCH", "DELETE", "OPTIONS"]
    const statusesSample = [100, 200, 300, 400, 500]
    // 16 * 6 * 5 = 480 http counters + 480 http histograms = 960 data points (< 2000), > 256 KiB JSON
    for (const route of routesSample)
      for (const method of methodsSample)
        for (const status of statusesSample)
          byteCapDiag.http(route, method, status, 0.05)

    await byteCapDiag.shutdown()
    assert.equal(oversizedRequests, 0)

    // 2. Restart reset identity across two Diagnostics instances
    const starts: string[] = []
    const restartReceiver = createServer(async (req, res) => {
      const raw = await readBody(req)
      const parsed = JSON.parse(raw.toString("utf8"))
      const ops = parsed.resourceMetrics[0].scopeMetrics[0].metrics.find(
        (m: { name: string }) => m.name === "conversations_operations_total"
      )
      if (ops) starts.push(ops.sum.dataPoints[0].startTimeUnixNano)
      res.writeHead(200)
      res.end("{}")
    })
    const restartPort = await listen(restartReceiver)
    t.after(() => closeServer(restartReceiver))

    const firstInstance = new Diagnostics(
      loadConfig("worker", {
        ...baseEnv,
        OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
          "http://127.0.0.1:" + restartPort + "/v1/metrics",
      }),
      { stream: { write() {} } }
    )
    firstInstance.count("job.execute", "success", "none")
    await firstInstance.shutdown()
    await delay(10)
    const secondInstance = new Diagnostics(
      loadConfig("worker", {
        ...baseEnv,
        OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
          "http://127.0.0.1:" + restartPort + "/v1/metrics",
      }),
      { stream: { write() {} } }
    )
    secondInstance.count("job.execute", "success", "none")
    await secondInstance.shutdown()

    assert.equal(starts.length, 2)
    assert.ok(BigInt(starts[1]!) > BigInt(starts[0]!))

    // 3. Shared lookup ownership: traces + metrics use ONE DiagnosticLookup (peak <= 1 child)
    let activeChildren = 0
    let peakChildren = 0
    let totalChildren = 0
    const { fork } = await import("node:child_process")
    const { DiagnosticLookup } = await import("../dist/diagnostic-lookup.js")
    const observedLookup = new DiagnosticLookup({
      launch: (module, options) => {
        activeChildren++
        totalChildren++
        peakChildren = Math.max(peakChildren, activeChildren)
        const child = fork(module, [], options)
        child.once("exit", () => {
          activeChildren--
        })
        return child
      },
    })
    const sharedPaths: string[] = []
    const sharedReceiver = createServer((req, res) => {
      sharedPaths.push(req.url ?? "")
      req.resume()
      res.writeHead(200)
      res.end("{}")
    })
    const sharedPort = await listen(sharedReceiver)
    t.after(() => closeServer(sharedReceiver))

    const sharedDiag = new Diagnostics(
      loadConfig("api", {
        ...baseEnv,
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:
          "http://localhost:" + sharedPort + "/v1/traces",
        OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
          "http://localhost:" + sharedPort + "/v1/metrics",
      }),
      { stream: { write() {} }, lookup: observedLookup }
    )
    await sharedDiag.run("command.admit", {}, async () => {})
    await sharedDiag.shutdown()
    assert.ok(totalChildren >= 1)
    assert.equal(peakChildren, 1)
    assert.equal(activeChildren, 0)
    assert.ok(sharedPaths.includes("/v1/traces"))
    assert.ok(sharedPaths.includes("/v1/metrics"))

    // 4. Startup failure cleanup: compiled API/worker/realtime with metrics enabled
    // must exit promptly (no leaked interval timer) and send 0 outbound flush requests.
    let startupReceiverHits = 0
    const startupReceiver = createServer((req, res) => {
      startupReceiverHits++
      req.resume()
      res.writeHead(200)
      res.end("{}")
    })
    const startupReceiverPort = await listen(startupReceiver)
    t.after(() => closeServer(startupReceiver))
    const entrypoints = [
      new URL("../../../apps/api/dist/index.js", import.meta.url).pathname,
      new URL("../../../apps/worker/dist/index.js", import.meta.url).pathname,
      new URL("../../../apps/realtime/dist/index.js", import.meta.url).pathname,
    ]
    for (const entry of entrypoints) {
      const res = await run(process.execPath, [entry], {
        env: {
          ...childEnvironment(),
          NODE_ENV: "production",
          OBSERVABILITY_ALLOW_PRIVATE_HTTP: "true",
          REDIS_URL: "redis://127.0.0.1:6379",
          DATABASE_URL: "postgresql://t:t@127.0.0.1/t",
          OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:
            "http://127.0.0.1:" + startupReceiverPort + "/v1/traces",
          OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
            "http://127.0.0.1:" + startupReceiverPort + "/v1/metrics",
          OTEL_EXPORTER_OTLP_METRICS_INTERVAL_SECONDS: "60",
          OBSERVABILITY_OTLP_AUTHORIZATION: "Bearer " + authCanary,
          // Missing required production secrets causes downstream config failure after new Diagnostics()
        },
        acceptExitCodes: [1],
        stage: "startup-cleanup",
        timeoutMs: 4000,
      })
      assert.equal(res.code, 1)
      assert.ok(!res.output.includes(authCanary))
      assert.ok(!res.errors.includes(authCanary))
    }
    assert.equal(startupReceiverHits, 0)

    // Non-flushing shutdown with queued spans and metrics shuts down BatchSpanProcessor cleanly with 0 I/O
    const noFlushDiag = new Diagnostics(
      loadConfig("api", {
        ...baseEnv,
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:
          "http://127.0.0.1:" + startupReceiverPort + "/v1/traces",
        OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
          "http://127.0.0.1:" + startupReceiverPort + "/v1/metrics",
      }),
      { stream: { write() {} }, metricsIntervalMs: 60000 }
    )
    await noFlushDiag.run("command.admit", {}, async () => {})
    await noFlushDiag.shutdown({ flush: false })
    assert.equal(startupReceiverHits, 0)

    // 5. All-disabled diagnostics creates zero timers/children/sockets (event loop exits naturally without shutdown)
    const disabledNaturalExit = await run(
      process.execPath,
      [
        "-e",
        `import { Diagnostics, loadConfig } from ${JSON.stringify(new URL("../dist/index.js", import.meta.url).href)};
       const d = new Diagnostics(loadConfig("api", { NODE_ENV: "test", REDIS_URL: "redis://127.0.0.1:1", DATABASE_URL: "postgresql://t:t@127.0.0.1/t", LOG_LEVEL: "silent" }));
       d.count("command.admit", "success", "none");`,
      ],
      {
        env: childEnvironment(),
        stage: "disabled-zero-background-work",
        timeoutMs: 3000,
      }
    )
    assert.equal(disabledNaturalExit.code, 0)

    // 6. Dual-signal DNS outage shutdown joins the single lookup child within the original shutdown budget
    let outageActive = 0
    let outagePeak = 0
    const holdFixture = new URL(
      "./fixtures/lookup-behavior.mjs",
      import.meta.url
    )
    const outageLookup = new DiagnosticLookup({
      worker: holdFixture,
      launch: (module, options) => {
        outageActive++
        outagePeak = Math.max(outagePeak, outageActive)
        const child = fork(module, ["hold"], options)
        child.once("exit", () => {
          outageActive--
        })
        return child
      },
    })
    const outageDiag = new Diagnostics(
      loadConfig("api", {
        ...baseEnv,
        SHUTDOWN_TIMEOUT_MS: "5000",
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:
          "http://stalled.example:4318/v1/traces",
        OTEL_EXPORTER_OTLP_METRICS_ENDPOINT:
          "http://stalled.example:4318/v1/metrics",
        OBSERVABILITY_OTLP_AUTHORIZATION: "Bearer " + authCanary,
      }),
      { stream: { write() {} }, lookup: outageLookup, metricsIntervalMs: 5000 }
    )
    await outageDiag.run("command.admit", {}, async () => {})
    const shutdownStarted = Date.now()
    await outageDiag.shutdown()
    assert.ok(Date.now() - shutdownStarted < 2500)
    assert.ok(outagePeak <= 1)
    assert.equal(outageActive, 0)
  }
)
