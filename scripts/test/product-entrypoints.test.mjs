import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

const readJson = (relativePath) =>
  JSON.parse(readFileSync(path.join(root, relativePath), "utf8"))

const extractTurboFilters = (script) => {
  const filters = []
  const pattern = /--filter=(?:'([^']+)'|"([^"]+)"|([^\s]+))/g
  for (const match of script.matchAll(pattern)) {
    filters.push(match[1] ?? match[2] ?? match[3])
  }
  return filters
}

const runTurboDry = (task, filters) => {
  const turboBin = path.join(root, "node_modules", ".bin", "turbo")
  const raw = execFileSync(
    turboBin,
    [
      "run",
      task,
      "--dry=json",
      ...filters.map((filter) => `--filter=${filter}`),
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        TURBO_TELEMETRY_DISABLED: "1",
      },
    }
  )
  return JSON.parse(raw)
}

const PRODUCT_PACKAGES = [
  "@conversations/api",
  "@conversations/database",
  "@conversations/realtime",
  "@conversations/service-runtime",
  "@conversations/shared",
  "@conversations/voice-provider",
  "@conversations/worker",
  "web",
]

const LEGACY_PACKAGES = ["widget", "@workspace/backend", "@workspace/math"]

test("root product build and dev scripts scope Turbo to current product targets without Convex", () => {
  const manifest = readJson("package.json")

  for (const key of ["build", "dev", "format"]) {
    const script = manifest.scripts[key]
    assert.equal(typeof script, "string", `missing root script ${key}`)
    assert.ok(
      script.includes(`turbo ${key}`),
      `expected root script ${key} to invoke turbo ${key}`
    )
    const filters = extractTurboFilters(script)
    assert.deepEqual(filters, ["@conversations/*", "web"])
  }

  assert.ok(
    manifest.scripts.dev.startsWith("pnpm services:build && "),
    "root dev script should build internal @conversations/* packages before starting dev targets"
  )
  assert.equal(
    manifest.scripts.lint,
    "pnpm services:lint && pnpm --filter web lint"
  )
  assert.equal(
    manifest.scripts.typecheck,
    "pnpm services:typecheck && pnpm --filter web typecheck"
  )
})

test("Turbo dry-run graphs for root build and dev exclude widget and backend and never invoke Convex", () => {
  const manifest = readJson("package.json")

  for (const task of ["build", "dev"]) {
    const filters = extractTurboFilters(manifest.scripts[task])
    const graph = runTurboDry(task, filters)

    assert.deepEqual([...graph.packages].sort(), [...PRODUCT_PACKAGES].sort())

    for (const excluded of LEGACY_PACKAGES) {
      assert.ok(
        !graph.packages.includes(excluded),
        `${task} packages must exclude ${excluded}`
      )
      assert.ok(
        !graph.tasks.some((entry) => entry.package === excluded),
        `${task} tasks must exclude ${excluded}`
      )
    }

    for (const entry of graph.tasks) {
      assert.ok(
        !/\bconvex\b/i.test(String(entry.command ?? "")),
        `${task} task ${entry.taskId} must never invoke Convex: ${entry.command}`
      )
    }
  }
})

test("personal workspace and backend services have no Convex runtime dependencies and keep legacy redirects", () => {
  const manifestPaths = [
    "apps/web/package.json",
    "apps/api/package.json",
    "apps/worker/package.json",
    "apps/realtime/package.json",
    "packages/shared/package.json",
    "packages/database/package.json",
    "packages/service-runtime/package.json",
    "packages/voice-provider/package.json",
  ]

  for (const manifestPath of manifestPaths) {
    const pkg = readJson(manifestPath)
    const deps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
    }
    assert.equal(
      deps.convex,
      undefined,
      `${manifestPath} must not depend on convex`
    )
    assert.equal(
      deps["@workspace/backend"],
      undefined,
      `${manifestPath} must not depend on @workspace/backend`
    )
  }

  assert.ok(
    existsSync(
      path.join(root, "apps/web/app/(dashboard)/plugins/vapi/page.tsx")
    ),
    "legacy /plugins/vapi redirect shim must be retained"
  )
  assert.ok(
    existsSync(
      path.join(
        root,
        "apps/web/app/(auth)/org-selection/[[...org-selection]]/page.tsx"
      )
    ),
    "legacy /org-selection redirect shim must be retained"
  )
})

test("retained legacy widget and backend keep offline test entrypoint and workspace audit coverage", () => {
  const manifest = readJson("package.json")
  assert.equal(
    manifest.scripts["legacy:test"],
    "pnpm --filter @workspace/backend test:compatibility"
  )

  const workspaceYaml = readFileSync(
    path.join(root, "pnpm-workspace.yaml"),
    "utf8"
  )
  assert.match(workspaceYaml, /apps\/\*/)
  assert.match(workspaceYaml, /packages\/\*/)

  assert.ok(existsSync(path.join(root, "apps/widget/package.json")))
  assert.ok(existsSync(path.join(root, "packages/backend/package.json")))

  const auditSource = readFileSync(
    path.join(root, "scripts/regression/audit.mjs"),
    "utf8"
  )
  assert.ok(
    auditSource.includes('"@workspace/backend"'),
    "workspace audit must continue covering @workspace/backend"
  )
})
