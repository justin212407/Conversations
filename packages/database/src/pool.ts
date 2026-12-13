import { X509Certificate } from "node:crypto"
import { isIP } from "node:net"
import pg from "pg"

export const MAX_DATABASE_CA_BYTES = 64 * 1024

const PEM_BLOCK =
  /-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]+?\n-----END CERTIFICATE-----/g

export function parseDatabaseCaCert(raw: string): string {
  if (
    typeof raw !== "string" ||
    raw.length === 0 ||
    Buffer.byteLength(raw, "utf8") > MAX_DATABASE_CA_BYTES
  )
    throw new Error("Invalid service configuration: DATABASE_CA_CERT")

  const normalized = (
    !raw.includes("\n") && raw.includes("\\n")
      ? raw.replaceAll("\\r\\n", "\n").replaceAll("\\n", "\n")
      : raw.replaceAll("\r\n", "\n")
  ).trim()

  if (!normalized)
    throw new Error("Invalid service configuration: DATABASE_CA_CERT")

  const blocks = normalized.match(PEM_BLOCK)
  if (!blocks || blocks.length === 0)
    throw new Error("Invalid service configuration: DATABASE_CA_CERT")

  const remainder = normalized.replace(PEM_BLOCK, "").trim()
  if (remainder.length > 0)
    throw new Error("Invalid service configuration: DATABASE_CA_CERT")

  for (const block of blocks) {
    try {
      // Validate every certificate block with Node's native X.509 parser.
      new X509Certificate(block)
    } catch {
      throw new Error("Invalid service configuration: DATABASE_CA_CERT")
    }
  }
  return blocks.join("\n") + "\n"
}

export function databasePoolOptions(
  connectionString: string,
  caCert: string | undefined,
  baseOptions: Omit<pg.PoolConfig, "connectionString" | "ssl"> = {}
): pg.PoolConfig {
  if (caCert === undefined || caCert === "")
    return { ...baseOptions, connectionString }

  const ca = parseDatabaseCaCert(caCert)

  let url: URL
  try {
    url = new URL(connectionString)
  } catch {
    throw new Error("Invalid service configuration: DATABASE_URL")
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname)
    throw new Error("Invalid service configuration: DATABASE_URL")

  let sslmodeCount = 0
  let sslCount = 0
  let applicationName: string | undefined

  for (const [rawKey, rawValue] of url.searchParams.entries()) {
    const key = rawKey.toLowerCase()
    const value = rawValue.toLowerCase()
    if (key === "sslrootcert")
      throw new Error("Invalid service configuration: DATABASE_URL")
    if (key === "sslmode") {
      sslmodeCount++
      if (sslmodeCount > 1 || !["require", "verify-full"].includes(value))
        throw new Error("Invalid service configuration: DATABASE_URL")
    } else if (key === "ssl") {
      sslCount++
      if (sslCount > 1 || !["true", "1"].includes(value))
        throw new Error("Invalid service configuration: DATABASE_URL")
    } else if (key === "application_name" && rawValue) {
      applicationName = rawValue
    }
  }

  const host = url.hostname.replace(/^\[|\]$/g, "")
  const port = url.port ? Number(url.port) : 5432
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid service configuration: DATABASE_URL")

  let user: string | undefined
  let password: string | undefined
  let database: string | undefined
  try {
    user = url.username ? decodeURIComponent(url.username) : undefined
    password = url.password ? decodeURIComponent(url.password) : undefined
    database = url.pathname.slice(1)
      ? decodeURIComponent(url.pathname.slice(1))
      : undefined
  } catch {
    throw new Error("Invalid service configuration: DATABASE_URL")
  }

  // Pass parsed fields instead of connectionString so pg's parser cannot overwrite ssl.ca.
  return {
    ...baseOptions,
    host,
    port,
    ...(user !== undefined ? { user } : {}),
    ...(password !== undefined ? { password } : {}),
    ...(database !== undefined ? { database } : {}),
    ...(applicationName !== undefined
      ? { application_name: applicationName }
      : {}),
    ssl: {
      ca,
      rejectUnauthorized: true,
      ...(isIP(host) ? {} : { servername: host }),
    },
  }
}

export function createDatabasePool(
  connectionString: string,
  caCert?: string,
  baseOptions: Omit<pg.PoolConfig, "connectionString" | "ssl"> = {}
): pg.Pool {
  return new pg.Pool(databasePoolOptions(connectionString, caCert, baseOptions))
}
