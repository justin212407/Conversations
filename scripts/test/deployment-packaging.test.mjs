import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { URL } from "node:url"

const readRepoFile = (relativePath) =>
  readFileSync(new URL("../../" + relativePath, import.meta.url), "utf8")

function parseDockerfileStages(content) {
  const logicalLines = []
  let buffer = ""
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!buffer && (!trimmed || trimmed.startsWith("#"))) continue
    if (trimmed.endsWith("\\")) {
      buffer += trimmed.slice(0, -1).trimEnd() + " "
      continue
    }
    logicalLines.push((buffer + trimmed).trim())
    buffer = ""
  }
  if (buffer.trim()) logicalLines.push(buffer.trim())

  const stages = []
  let current = null
  for (const line of logicalLines) {
    const match = /^([A-Z]+)\s+([\s\S]+)$/i.exec(line)
    if (!match) continue
    const keyword = match[1].toUpperCase()
    const value = match[2].trim()
    if (keyword === "FROM") {
      const fromMatch = /^(.+?)(?:\s+AS\s+([A-Za-z0-9._-]+))?$/i.exec(value)
      assert.ok(fromMatch, "Expected valid FROM instruction: " + line)
      current = {
        from: fromMatch[1].trim(),
        name: fromMatch[2]?.toLowerCase() ?? null,
        instructions: [],
      }
      stages.push(current)
      continue
    }
    if (current) {
      current.instructions.push({ keyword, value, raw: line })
    }
  }
  return stages
}

function parseAssignments(stage, keyword) {
  const entries = []
  for (const instruction of stage.instructions) {
    if (instruction.keyword !== keyword) continue
    const tokens = instruction.value.split(/\s+/).filter(Boolean)
    if (keyword === "ENV" && tokens.length >= 2 && !tokens[0].includes("=")) {
      entries.push({
        name: tokens[0],
        hasDefault: true,
        value: tokens.slice(1).join(" "),
      })
      continue
    }
    for (const token of tokens) {
      const match = /^([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/.exec(token)
      if (!match) continue
      entries.push({
        name: match[1],
        hasDefault: match[2] !== undefined,
        value: match[2],
      })
    }
  }
  return entries
}

function findStage(stages, name) {
  const stage = stages.find((candidate) => candidate.name === name)
  assert.ok(stage, `Expected Dockerfile stage "${name}"`)
  return stage
}

const FORBIDDEN_SECRET_NAMES = [
  "CLERK_SECRET_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "DATABASE_URL",
  "REDIS_URL",
  "REALTIME_INTERNAL_SECRET",
  "METRICS_BEARER_TOKEN",
]

const EXPECTED_PUBLIC_WEB_ARGS = [
  "NEXT_PUBLIC_API_URL",
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_CLERK_SIGN_IN_URL",
  "NEXT_PUBLIC_CLERK_SIGN_UP_URL",
]

test("Dockerfile defines explicit services, frontend dev, and production web stages", () => {
  const stages = parseDockerfileStages(readRepoFile("Dockerfile"))
  const names = stages.map((stage) => stage.name)

  assert.ok(names.includes("base"))
  assert.ok(names.includes("services"))
  assert.ok(names.includes("frontend"))
  assert.ok(names.includes("web-builder"))
  assert.ok(names.includes("web"))

  const services = findStage(stages, "services")
  const servicesEnvs = parseAssignments(services, "ENV")
  assert.ok(
    servicesEnvs.some(
      (entry) => entry.name === "NODE_ENV" && entry.value === "production"
    )
  )
  assert.ok(
    services.instructions.some(
      (instruction) =>
        instruction.keyword === "USER" && instruction.value === "node"
    )
  )

  const frontend = findStage(stages, "frontend")
  const frontendEnvs = parseAssignments(frontend, "ENV")
  assert.ok(
    frontendEnvs.some(
      (entry) => entry.name === "NODE_ENV" && entry.value === "development"
    )
  )
  assert.ok(
    frontend.instructions.some(
      (instruction) =>
        instruction.keyword === "CMD" && instruction.value.includes('"dev"')
    )
  )
})

test("Dockerfile final stage is the non-root production web target, not frontend dev", () => {
  const stages = parseDockerfileStages(readRepoFile("Dockerfile"))
  const lastStage = stages.at(-1)
  assert.ok(lastStage)
  assert.equal(lastStage.name, "web")
  assert.notEqual(lastStage.name, "frontend")

  const envs = parseAssignments(lastStage, "ENV")
  assert.ok(
    envs.some(
      (entry) => entry.name === "NODE_ENV" && entry.value === "production"
    )
  )
  assert.ok(
    !envs.some(
      (entry) => entry.name === "NODE_ENV" && entry.value === "development"
    )
  )
  assert.ok(
    envs.some((entry) => entry.name === "HOST" && entry.value === "0.0.0.0")
  )
  assert.ok(
    envs.some((entry) => entry.name === "PORT" && entry.value === "3000")
  )
  assert.ok(
    envs.some(
      (entry) => entry.name === "NEXT_TELEMETRY_DISABLED" && entry.value === "1"
    )
  )

  assert.ok(
    lastStage.instructions.some(
      (instruction) =>
        instruction.keyword === "USER" && instruction.value === "node"
    )
  )
  const cmds = lastStage.instructions.filter(
    (instruction) => instruction.keyword === "CMD"
  )
  assert.equal(cmds.length, 1)
  assert.match(cmds[0].value, /next start/)
  assert.doesNotMatch(cmds[0].value, /next dev/)
  assert.match(cmds[0].value, /\$\{HOST:-0\.0\.0\.0\}/)
  assert.match(cmds[0].value, /\$\{PORT:-3000\}/)
})

test("Dockerfile production web stages accept only public NEXT_PUBLIC_* build args and exclude secrets and unrelated packages", () => {
  const dockerfile = readRepoFile("Dockerfile")
  const stages = parseDockerfileStages(dockerfile)
  const webBuilder = findStage(stages, "web-builder")
  const web = findStage(stages, "web")

  for (const stage of [webBuilder, web]) {
    const args = parseAssignments(stage, "ARG")
    assert.deepEqual(
      args.map((entry) => entry.name),
      EXPECTED_PUBLIC_WEB_ARGS
    )
    for (const arg of args) {
      assert.ok(
        arg.name.startsWith("NEXT_PUBLIC_"),
        `Unexpected non-public build ARG "${arg.name}" in stage "${stage.name}"`
      )
    }
    const apiUrlArg = args.find((entry) => entry.name === "NEXT_PUBLIC_API_URL")
    const clerkKeyArg = args.find(
      (entry) => entry.name === "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"
    )
    assert.equal(apiUrlArg?.hasDefault, false)
    assert.equal(clerkKeyArg?.hasDefault, false)

    const copies = stage.instructions.filter(
      (instruction) => instruction.keyword === "COPY"
    )
    assert.ok(copies.length > 0)
    for (const copy of copies) {
      assert.doesNotMatch(copy.value, /(?:^|\s)\.\s+\.(?:$|\s)/)
      assert.doesNotMatch(copy.value, /apps\/widget/)
      assert.doesNotMatch(copy.value, /packages\/backend/)
      assert.doesNotMatch(copy.value, /apps\/(?:api|worker|realtime)/)
      assert.doesNotMatch(
        copy.value,
        /packages\/(?:database|service-runtime|voice-provider)/
      )
    }
  }

  for (const stage of stages) {
    const declaredNames = [
      ...parseAssignments(stage, "ARG"),
      ...parseAssignments(stage, "ENV"),
    ].map((entry) => entry.name)
    for (const secret of FORBIDDEN_SECRET_NAMES) {
      assert.ok(
        !declaredNames.includes(secret),
        `Dockerfile stage "${stage.name}" must never declare secret "${secret}"`
      )
    }
  }

  const webBuilderRuns = webBuilder.instructions
    .filter((instruction) => instruction.keyword === "RUN")
    .map((instruction) => instruction.value)
  assert.ok(
    webBuilderRuns.some((value) =>
      value.includes("pnpm install --frozen-lockfile")
    )
  )
  assert.ok(
    webBuilderRuns.some((value) => value.includes("pnpm --filter web build"))
  )

  const webPackageJson = JSON.parse(readRepoFile("apps/web/package.json"))
  assert.match(webPackageJson.scripts.build, /\bnext build\b/)

  const webCopies = web.instructions.filter(
    (instruction) => instruction.keyword === "COPY"
  )
  assert.ok(
    webCopies.every((copy) => copy.value.includes("--chown=node:node")),
    "Production web runtime stage must copy files owned by node:node"
  )
  assert.ok(
    webCopies.some((copy) => copy.value.includes("/app/apps/web/.next"))
  )
})

test("docker-compose.yml explicitly targets services and frontend dev stages", () => {
  const compose = readRepoFile("docker-compose.yml")
  const buildTargets = [
    ...compose.matchAll(
      /build:\s*\n(?:\s+[^\n]+\n)*?\s+target:\s*([A-Za-z0-9._-]+)/g
    ),
  ].map((match) => match[1])
  const buildBlocks = [...compose.matchAll(/^\s*build:\s*$/gm)]

  assert.equal(
    buildTargets.length,
    buildBlocks.length,
    "Every build block in docker-compose.yml must declare an explicit target"
  )
  assert.ok(buildTargets.includes("services"))
  assert.ok(buildTargets.includes("frontend"))
  assert.match(
    compose,
    /x-service:\s*&service[\s\S]*?build:\s*\n\s+context:\s*\.[\s\S]*?target:\s*services/
  )
  assert.match(
    compose,
    /\n\s+web:\s*\n\s+profiles:\s*\["frontend"\][\s\S]*?build:\s*\n\s+context:\s*\.[\s\S]*?target:\s*frontend/
  )
})

test(".dockerignore excludes environment files and private working artifacts", () => {
  const lines = readRepoFile(".dockerignore")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))

  const excludesEnv =
    lines.includes("**/.env*") ||
    lines.includes(".env*") ||
    (lines.includes(".env") && lines.includes(".env.*"))
  assert.ok(excludesEnv, ".dockerignore must exclude .env and .env.* files")
  assert.ok(lines.includes("docs/local-change-log.md"))
  assert.ok(lines.includes(".commandcode"))

  const negations = lines.filter((line) => line.startsWith("!"))
  for (const negation of negations) {
    assert.match(
      negation,
      /\.env\.example$/,
      "Only .env.example may be re-included via negation in .dockerignore"
    )
  }
})
