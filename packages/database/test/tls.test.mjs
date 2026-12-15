import assert from "node:assert/strict"
import { Buffer } from "node:buffer"
import { test } from "node:test"
import { execFileSync, spawn } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import process from "node:process"
import { TLSSocket } from "node:tls"
import { URL } from "node:url"
import {
  MAX_DATABASE_CA_BYTES,
  createDatabasePool,
  databasePoolOptions,
  parseDatabaseCaCert,
} from "../dist/index.js"

const passwordCanary = "DB_TLS_PASSWORD_CANARY_64"
const certCanary = "DB_TLS_CERT_CANARY_64"

function makeCert(dir, name, cn, san, caKey, caCert) {
  const keyPath = join(dir, name + ".key")
  const csrPath = join(dir, name + ".csr")
  const certPath = join(dir, name + ".crt")
  const extPath = join(dir, name + ".ext")
  if (!caKey) {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        keyPath,
        "-out",
        certPath,
        "-days",
        "1",
        "-subj",
        "/CN=" + cn,
        "-addext",
        "basicConstraints=critical,CA:TRUE",
        "-addext",
        "keyUsage=critical,keyCertSign,cRLSign",
      ],
      { stdio: "ignore" }
    )
    return { keyPath, certPath }
  }
  execFileSync(
    "openssl",
    [
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      keyPath,
      "-out",
      csrPath,
      "-subj",
      "/CN=" + cn,
    ],
    { stdio: "ignore" }
  )
  execFileSync(
    "sh",
    [
      "-c",
      `printf "subjectAltName=%s\\nbasicConstraints=CA:FALSE\\nkeyUsage=digitalSignature,keyEncipherment\\nextendedKeyUsage=serverAuth\\n" "$1" > "$2"`,
      "_",
      san,
      extPath,
    ],
    { stdio: "ignore" }
  )
  execFileSync(
    "openssl",
    [
      "x509",
      "-req",
      "-in",
      csrPath,
      "-CA",
      caCert,
      "-CAkey",
      caKey,
      "-CAcreateserial",
      "-out",
      certPath,
      "-days",
      "1",
      "-extfile",
      extPath,
    ],
    { stdio: "ignore" }
  )
  return { keyPath, certPath }
}

function pgErrorFrame(message) {
  const payload = Buffer.from(`SFATAL\0C28P01\0M${message}\0\0`, "utf8")
  const frame = Buffer.alloc(1 + 4 + payload.length)
  frame[0] = 0x45 // 'E' ErrorResponse
  frame.writeInt32BE(4 + payload.length, 1)
  payload.copy(frame, 5)
  return frame
}

async function startMockPgTlsServer(key, cert) {
  let secured = 0
  let receivedStartup = 0
  const sockets = new Set()
  const server = createServer((rawSocket) => {
    sockets.add(rawSocket)
    rawSocket.once("close", () => sockets.delete(rawSocket))
    rawSocket.once("data", (chunk) => {
      // PostgreSQL SSLRequest is 8 bytes: length=8, code=80877103
      if (chunk.length === 8 && chunk.readInt32BE(4) === 80877103) {
        rawSocket.write("S")
        const tlsSocket = new TLSSocket(rawSocket, {
          isServer: true,
          key,
          cert,
        })
        sockets.add(tlsSocket)
        tlsSocket.once("close", () => sockets.delete(tlsSocket))
        tlsSocket.on("error", () => {})
        tlsSocket.once("secure", () => {
          secured++
        })
        tlsSocket.once("data", () => {
          receivedStartup++
          tlsSocket.end(pgErrorFrame("tls_verified_sentinel"))
        })
      } else {
        rawSocket.destroy()
      }
    })
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (!address || typeof address === "string")
    throw new Error("Missing listener address")
  return {
    port: address.port,
    get secured() {
      return secured
    },
    get receivedStartup() {
      return receivedStartup
    },
    async close() {
      for (const s of sockets) s.destroy()
      await new Promise((resolve) => server.close(() => resolve()))
    },
  }
}

function runMigrateCli(env) {
  const cli = new URL("../dist/migrate-cli.js", import.meta.url).pathname
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli], {
      env: { PATH: process.env.PATH, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (d) => (stdout += d))
    child.stderr.on("data", (d) => (stderr += d))
    child.once("error", reject)
    child.once("close", (code) => resolve({ code, stdout, stderr }))
  })
}

test("DATABASE_CA_CERT validates X.509 PEM strictly and rejects TLS downgrades without leaking values", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "conv-db-tls-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const ca = makeCert(dir, "ca", "Conversations Test CA")
  const caPem = await readFile(ca.certPath, "utf8")
  const escapedPem = caPem.trim().replaceAll("\n", "\\n")

  // Valid multiline and single-line escaped PEM normalize identically
  assert.equal(parseDatabaseCaCert(caPem), parseDatabaseCaCert(escapedPem))

  // Absent/empty CA preserves existing connectionString behavior
  const plain = databasePoolOptions(
    "postgresql://u:p@127.0.0.1:5432/db",
    undefined,
    { max: 3 }
  )
  assert.equal(plain.connectionString, "postgresql://u:p@127.0.0.1:5432/db")
  assert.equal(plain.max, 3)

  // Invalid/malformed/oversized CA values fail with field name only
  const badCas = [
    " ",
    "\n\t",
    "not-a-cert-" + certCanary,
    "-----BEGIN CERTIFICATE-----\n" +
      certCanary +
      "\n-----END CERTIFICATE-----",
    caPem + "\nextra-junk-" + certCanary,
    caPem + "A".repeat(MAX_DATABASE_CA_BYTES + 1),
  ]
  for (const bad of badCas) {
    assert.throws(
      () =>
        databasePoolOptions(
          `postgresql://user:${passwordCanary}@localhost:5432/app?sslmode=verify-full`,
          bad
        ),
      (error) =>
        error instanceof Error &&
        error.message === "Invalid service configuration: DATABASE_CA_CERT" &&
        !error.message.includes(certCanary) &&
        !error.message.includes(passwordCanary)
    )
  }

  // Strict case-insensitive TLS allowlist when DATABASE_CA_CERT is set
  const badUrls = [
    `postgresql://user:${passwordCanary}@localhost:5432/app?sslmode=disable`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?sslmode=allow`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?sslmode=prefer`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?sslmode=verify-ca`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?sslmode=no-verify`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?SSLMODE=VERIFY-CA`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?sslmode=unknown`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?sslmode=require&sslmode=verify-full`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?ssl=false`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?ssl=0`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?ssl=no-verify`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?SSL=FALSE`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?ssl=true&ssl=1`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?sslrootcert=/tmp/other.pem`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?SSLROOTCERT=/tmp/other.pem`,
  ]
  for (const badUrl of badUrls) {
    assert.throws(
      () => databasePoolOptions(badUrl, caPem),
      (error) =>
        error instanceof Error &&
        error.message === "Invalid service configuration: DATABASE_URL" &&
        !error.message.includes(passwordCanary)
    )
  }

  // Valid allowlisted TLS query params succeed and omit connectionString so pg cannot overwrite ssl.ca
  for (const goodUrl of [
    `postgresql://user:${passwordCanary}@localhost:5432/app`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?sslmode=require`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?sslmode=verify-full`,
    `postgresql://user:${passwordCanary}@localhost:5432/app?SSLMODE=VERIFY-FULL&SSL=1`,
  ]) {
    const opts = databasePoolOptions(goodUrl, caPem, { max: 5 })
    assert.equal(opts.connectionString, undefined)
    assert.equal(opts.host, "localhost")
    assert.equal(opts.port, 5432)
    assert.equal(opts.database, "app")
    assert.equal(opts.ssl.rejectUnauthorized, true)
    assert.equal(opts.ssl.servername, "localhost")
    assert.equal(opts.ssl.ca, parseDatabaseCaCert(caPem))
  }
})

test("real pg.Pool and migrate-cli enforce strict CA and hostname verification (verify-full)", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "conv-db-tls-live-"))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const ca = makeCert(dir, "ca", "Conversations Test CA")
  const otherCa = makeCert(dir, "other-ca", "Untrusted CA")
  const goodServerCert = makeCert(
    dir,
    "localhost-server",
    "localhost",
    "DNS:localhost",
    ca.keyPath,
    ca.certPath
  )
  const wrongHostCert = makeCert(
    dir,
    "wrong-host-server",
    "other.example",
    "DNS:other.example",
    ca.keyPath,
    ca.certPath
  )

  const caPem = await readFile(ca.certPath, "utf8")
  const otherCaPem = await readFile(otherCa.certPath, "utf8")
  const escapedCaPem = caPem.trim().replaceAll("\n", "\\n")

  const goodServer = await startMockPgTlsServer(
    await readFile(goodServerCert.keyPath),
    await readFile(goodServerCert.certPath)
  )
  t.after(() => goodServer.close())

  const wrongHostServer = await startMockPgTlsServer(
    await readFile(wrongHostCert.keyPath),
    await readFile(wrongHostCert.certPath)
  )
  t.after(() => wrongHostServer.close())

  // 1. Valid multiline CA + matching hostname reaches Postgres StartupMessage (verify-full pass)
  const goodPool = createDatabasePool(
    `postgresql://user:${passwordCanary}@localhost:${goodServer.port}/app?sslmode=verify-full`,
    caPem,
    { max: 1, connectionTimeoutMillis: 3000 }
  )
  t.after(() => goodPool.end())
  await assert.rejects(
    goodPool.connect(),
    (error) =>
      error instanceof Error && error.message === "tls_verified_sentinel"
  )
  assert.equal(goodServer.secured, 1)
  assert.equal(goodServer.receivedStartup, 1)

  // 2. Valid single-line \n-escaped CA also completes TLS verification
  const escapedPool = createDatabasePool(
    `postgresql://user:${passwordCanary}@localhost:${goodServer.port}/app?sslmode=require`,
    escapedCaPem,
    { max: 1, connectionTimeoutMillis: 3000 }
  )
  t.after(() => escapedPool.end())
  await assert.rejects(
    escapedPool.connect(),
    (error) =>
      error instanceof Error && error.message === "tls_verified_sentinel"
  )
  assert.equal(goodServer.secured, 2)
  assert.equal(goodServer.receivedStartup, 2)

  // 3. Wrong CA is rejected during TLS handshake before reaching Postgres startup
  const wrongCaPool = createDatabasePool(
    `postgresql://user:${passwordCanary}@localhost:${goodServer.port}/app?sslmode=verify-full`,
    otherCaPem,
    { max: 1, connectionTimeoutMillis: 3000 }
  )
  t.after(() => wrongCaPool.end())
  await assert.rejects(
    wrongCaPool.connect(),
    (error) =>
      error instanceof Error &&
      error.message !== "tls_verified_sentinel" &&
      /unable to verify|self-signed|certificate/i.test(error.message)
  )
  assert.equal(goodServer.receivedStartup, 2)

  // 4. Valid CA + wrong server hostname (other.example served at localhost) is rejected
  const wrongHostPool = createDatabasePool(
    `postgresql://user:${passwordCanary}@localhost:${wrongHostServer.port}/app?sslmode=verify-full`,
    caPem,
    { max: 1, connectionTimeoutMillis: 3000 }
  )
  t.after(() => wrongHostPool.end())
  await assert.rejects(
    wrongHostPool.connect(),
    (error) =>
      error instanceof Error && error.code === "ERR_TLS_CERT_ALTNAME_INVALID"
  )
  assert.equal(wrongHostServer.receivedStartup, 0)

  // 5. Compiled migrate-cli enforces DATABASE_CA_CERT identically without printing secrets
  const cliOk = await runMigrateCli({
    DATABASE_URL: `postgresql://user:${passwordCanary}@localhost:${goodServer.port}/app?sslmode=verify-full`,
    DATABASE_CA_CERT: escapedCaPem,
  })
  assert.equal(cliOk.code, 1) // rejected by mock sentinel auth error after TLS succeeded
  assert.equal(goodServer.receivedStartup, 3)
  assert.ok(!cliOk.stderr.includes(passwordCanary))
  assert.ok(!cliOk.stdout.includes(passwordCanary))

  const cliBadCa = await runMigrateCli({
    DATABASE_URL: `postgresql://user:${passwordCanary}@localhost:${goodServer.port}/app?sslmode=verify-full`,
    DATABASE_CA_CERT: otherCaPem,
  })
  assert.equal(cliBadCa.code, 1)
  assert.equal(goodServer.receivedStartup, 3) // TLS rejected before StartupMessage
  assert.ok(!cliBadCa.stderr.includes(passwordCanary))
})
