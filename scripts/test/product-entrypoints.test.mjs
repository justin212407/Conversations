import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { auditReport } from "../regression/audit.mjs"
import { childEnvironment } from "../regression/runtime.mjs"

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
  const turboName = process.platform === "win32" ? "turbo.cmd" : "turbo"
  const turboBin = path.join(root, "node_modules", ".bin", turboName)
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
        ...childEnvironment(),
        TURBO_TELEMETRY_DISABLED: "1",
        TURBO_NO_UPDATE_NOTIFIER: "1",
      },
    }
  )
  return JSON.parse(raw)
}

const PRODUCT_MANIFEST_PATHS = [
  "apps/web/package.json",
  "apps/api/package.json",
  "apps/worker/package.json",
  "apps/realtime/package.json",
  "packages/shared/package.json",
  "packages/database/package.json",
  "packages/service-runtime/package.json",
  "packages/voice-provider/package.json",
]

const PRODUCT_PACKAGES = PRODUCT_MANIFEST_PATHS.map(
  (manifestPath) => readJson(manifestPath).name
)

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

test("Turbo dry-run graphs for root build, dev, and format exclude widget and backend and never invoke Convex", () => {
  const manifest = readJson("package.json")

  for (const task of ["build", "dev", "format"]) {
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

test("personal workspace, shared UI, and backend services have no Convex runtime dependencies and keep legacy redirects", () => {
  for (const manifestPath of [
    ...PRODUCT_MANIFEST_PATHS,
    "packages/ui/package.json",
  ]) {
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

  for (const redirectFile of [
    "apps/web/app/(dashboard)/plugins/vapi/page.tsx",
    "apps/web/app/(auth)/org-selection/[[...org-selection]]/page.tsx",
  ]) {
    const fullPath = path.join(root, redirectFile)
    assert.ok(existsSync(fullPath), `missing redirect shim ${redirectFile}`)
    const source = readFileSync(fullPath, "utf8")
    assert.match(
      source,
      /redirect\(\s*["']\/conversations["']\s*\)/,
      `${redirectFile} must redirect to /conversations`
    )
  }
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

  const report = auditReport(
    {
      metadata: {
        vulnerabilities: {
          info: 0,
          low: 1,
          moderate: 0,
          high: 0,
          critical: 0,
        },
      },
      advisories: {
        1: {
          url: "https://github.com/advisories/GHSA-1111-2222-3333",
          module_name: "example-legacy-pkg",
          severity: "low",
          findings: [
            {
              version: "1.0.0",
              paths: [
                "apps/widget > @workspace/backend@link:../../packages/backend > example-legacy-pkg@1.0.0",
                "packages/backend > example-legacy-pkg@1.0.0",
              ],
            },
          ],
        },
      },
    },
    1
  )
  assert.equal(report.status, "passed")
  assert.deepEqual(report.advisories[0].affected[0].chains, [
    "apps/widget>@workspace/backend>example-legacy-pkg@1.0.0",
    "packages/backend>example-legacy-pkg@1.0.0",
  ])
})
