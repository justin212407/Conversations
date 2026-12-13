import { z } from "zod"
import type { ServiceName } from "@conversations/shared"
import { parseTransportUrl } from "./transport-url.js"

const address = (protocols: string[]) =>
  z
    .string()
    .url()
    .refine((value) => {
      const url = new URL(value)
      return protocols.includes(url.protocol) && !!url.hostname
    }, "must use a supported connection protocol")
const optionalNonEmpty = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().optional()
)
const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535),
  PUBLIC_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  METRICS_BEARER_TOKEN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^[A-Za-z0-9_-]{43,256}$/)
      .optional()
  ),
  // Keep raw syntax intact for parseTransportUrl below; .url() may repair it.
  OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: optionalNonEmpty,
  OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: optionalNonEmpty,
  OTEL_EXPORTER_OTLP_METRICS_INTERVAL_SECONDS: z.preprocess(
    (value) => (value === "" || value === undefined ? "30" : value),
    z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(300))
  ),
  OBSERVABILITY_OTLP_AUTHORIZATION: optionalNonEmpty,
  OBSERVABILITY_OTLP_TRACES_AUTHORIZATION: optionalNonEmpty,
  OBSERVABILITY_OTLP_METRICS_AUTHORIZATION: optionalNonEmpty,
  TRACE_SAMPLE_RATIO: z.coerce.number().min(0).max(1).default(0.1),
  OBSERVABILITY_ALLOW_PRIVATE_HTTP: z.enum(["true", "false"]).default("false"),
  REDIS_URL: address(["redis:", "rediss:"]).refine((value) => {
    const db = new URL(value).pathname.slice(1)
    return db === "" || /^\d+$/.test(db)
  }, "must contain a nonnegative database number"),
  DATABASE_URL: address(["postgres:", "postgresql:"]).optional(),
  DATABASE_CA_CERT: optionalNonEmpty,
  HEALTH_TIMEOUT_MS: z.coerce.number().int().min(100).max(10000).default(1500),
  SHUTDOWN_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(30000)
    .default(10000),
})
export type ServiceConfig = z.infer<typeof envSchema> & { service: ServiceName }

function validDiagnosticAuthorization(value: string): boolean {
  return (
    value.length <= 2048 &&
    /^(?:Basic [A-Za-z0-9+/]+={0,2}|Bearer [A-Za-z0-9._~+/-]+=*)$/.test(value)
  )
}

function validateCollectorEndpoint(
  raw: string | undefined,
  data: z.infer<typeof envSchema>,
  field:
    | "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"
    | "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT"
): URL | undefined {
  if (!raw) return undefined
  const url = parseTransportUrl(raw)
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    (data.NODE_ENV === "production" &&
      url.protocol !== "https:" &&
      data.OBSERVABILITY_ALLOW_PRIVATE_HTTP !== "true")
  )
    throw new Error("Invalid service configuration: " + field)
  return url
}

export function resolveDiagnosticAuthorization(
  config: ServiceConfig,
  signal: "TRACES" | "METRICS"
): string | undefined {
  if (signal === "TRACES") {
    if (!config.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) return undefined
    return (
      config.OBSERVABILITY_OTLP_TRACES_AUTHORIZATION ??
      config.OBSERVABILITY_OTLP_AUTHORIZATION
    )
  }
  if (!config.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT) return undefined
  return (
    config.OBSERVABILITY_OTLP_METRICS_AUTHORIZATION ??
    config.OBSERVABILITY_OTLP_AUTHORIZATION
  )
}

export function loadConfig(
  service: ServiceName,
  env: NodeJS.ProcessEnv = process.env
): ServiceConfig {
  const ports = { api: 4300, realtime: 4301, worker: 4302 }
  const parsed = envSchema.safeParse({
    ...env,
    PORT: env.PORT ?? ports[service],
  })
  if (!parsed.success) {
    // Deliberately report field names only: a URL can contain a password.
    const fields = [
      ...new Set(parsed.error.issues.map((issue) => issue.path.join("."))),
    ]
    throw new Error("Invalid service configuration: " + fields.join(", "))
  }
  if (
    parsed.data.PUBLIC_PORT !== undefined &&
    (service === "worker" || parsed.data.PUBLIC_PORT === parsed.data.PORT)
  )
    throw new Error("Invalid service configuration: PUBLIC_PORT")
  if (service !== "realtime" && !parsed.data.DATABASE_URL) {
    throw new Error("Invalid service configuration: DATABASE_URL is required")
  }
  const tracesUrl = validateCollectorEndpoint(
    parsed.data.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
    parsed.data,
    "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"
  )
  const metricsUrl = validateCollectorEndpoint(
    parsed.data.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT,
    parsed.data,
    "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT"
  )
  for (const field of [
    "OBSERVABILITY_OTLP_AUTHORIZATION",
    "OBSERVABILITY_OTLP_TRACES_AUTHORIZATION",
    "OBSERVABILITY_OTLP_METRICS_AUTHORIZATION",
  ] as const) {
    const value = parsed.data[field]
    if (value !== undefined && !validDiagnosticAuthorization(value))
      throw new Error("Invalid service configuration: " + field)
  }
  if (parsed.data.OBSERVABILITY_OTLP_TRACES_AUTHORIZATION && !tracesUrl)
    throw new Error(
      "Invalid service configuration: OBSERVABILITY_OTLP_TRACES_AUTHORIZATION"
    )
  if (parsed.data.OBSERVABILITY_OTLP_METRICS_AUTHORIZATION && !metricsUrl)
    throw new Error(
      "Invalid service configuration: OBSERVABILITY_OTLP_METRICS_AUTHORIZATION"
    )
  if (parsed.data.OBSERVABILITY_OTLP_AUTHORIZATION) {
    const sharedByTraces = Boolean(
      tracesUrl && !parsed.data.OBSERVABILITY_OTLP_TRACES_AUTHORIZATION
    )
    const sharedByMetrics = Boolean(
      metricsUrl && !parsed.data.OBSERVABILITY_OTLP_METRICS_AUTHORIZATION
    )
    if (!sharedByTraces && !sharedByMetrics)
      throw new Error(
        "Invalid service configuration: OBSERVABILITY_OTLP_AUTHORIZATION"
      )
    if (
      sharedByTraces &&
      sharedByMetrics &&
      tracesUrl!.origin !== metricsUrl!.origin
    )
      throw new Error(
        "Invalid service configuration: OBSERVABILITY_OTLP_AUTHORIZATION"
      )
  }
  if (service === "realtime") {
    return {
      ...parsed.data,
      DATABASE_URL: undefined,
      DATABASE_CA_CERT: undefined,
      service,
    }
  }
  return { ...parsed.data, service }
}

export function redisConnectionOptions(connectionUrl: string) {
  const url = new URL(connectionUrl)
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: Number(url.pathname.slice(1) || 0),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  }
}
