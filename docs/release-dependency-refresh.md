# Release dependency audit refresh evidence

Issue [#60](https://github.com/justin212407/Conversations/issues/60) addresses newly disclosed findings in the retained dependencies after the earlier security work. The [plan](../plans/release-dependency-refresh.md) was committed as `a2b26e6` before package edits, on base `98e232e109725c24f66472d855442515ed725200`. PR #59's whole-workspace audit failed in run 49015093584 / job 150763206502; this record describes the separate local remediation, not a hosted pass.

## Exact changes and supported peers

| Package | Prior resolution | Selected resolution | Advisory |
| --- | --- | --- | --- |
| Convex, backend and widget | 1.42.0 | 1.48.0 | [GHSA-qw8j-4xj7-6f28](https://github.com/advisories/GHSA-qw8j-4xj7-6f28), high, patched 1.48.0 |
| convex-helpers, backend and Agent peer instances | 0.1.119 | 0.1.132 | [GHSA-g5c8-w9fp-h5vm](https://github.com/advisories/GHSA-g5c8-w9fp-h5vm), high, patched 0.1.127; [GHSA-wpxp-gqx6-4p5w](https://github.com/advisories/GHSA-wpxp-gqx6-4p5w), moderate, patched 0.1.132 |

Both versions are exact direct pins. Published helpers 0.1.132 requires Convex `^1.46.0` and accepts existing React 19, Zod 4, Hono 4 and TypeScript 5.9.3/6.0.3 peers. Agent 0.2.12 accepts Convex `^1.23.0` / helpers `^0.1.103`; convex-test 0.0.54 accepts Convex `^1.32.0`. Convex 1.48.0 requires Node >=20; verification uses Node 22.23.5 / pnpm 10.4.1. The existing compiler split and Agent declaration patch remain intact.

The lockfile changes only these two package resolutions, their integrity/engine/peer metadata and corresponding importer/peer-context references (29 added and 29 removed lines). A resolver attempt refreshed the pre-existing `latest` TypeScript declarations; that unrelated change was discarded before the clean frozen installation. Root package.json, root dependency versions, audit implementation, severity threshold, legacy importers, application source and generated clients are unchanged. Final lockfile SHA256: `05c5f04a85686ef6eb348315c6034da78d9a50b881db161005fef0f4c6701809`.

## Behavior and shipped artifact checks

Three new offline tests execute installed helpers with actual in-memory Convex storage. Both stream and paginator retain owner index constraints for foreign issued cursors and crafted prefix cursors in ascending and descending order; ordinary two-page continuation returns the same three owned rows. The RLS test denies ID-only reads, patch, replace and delete against a rule-less table under default-deny, retains the original private row, and confirms an explicitly allowed row remains readable and writable. These checks assert security behavior, not version strings.

The installed Convex CLI bundle contains the loopback Host check before the deployment-key route and returns 403 for other hosts. A one-off inspection evaluates its shipped pure predicate against nine allowed/denied cases, including wrong ports and attacker host spellings, without starting the CLI or a local deployment. Inspected bundle SHA256: `78451305aadee74beb16dda67b1c44ea0e26b771c32658ca648d1f59c8cb6540`. Installed helpers' runtime intersects cursor bounds with existing query bounds and applies default-deny when an ID's table has no rule; the new behavioral tests exercise those paths.

Existing retained compatibility tests still exercise component validator/index inclusion, stored message fields, exact widget text/identity grouping, configured Google context, synthetic generation/streaming, bounded pending recovery and declaration guards. There is no intended architecture or user-flow change. No remote Convex dev/build/codegen/deploy, old-data mutation, real provider request or paid/cloud action was performed.

## Local verification

Commands run in the isolated worktree with an environment allowlist and no application env-file loading. Heavy gates run serially. Build-only settings use `NEXT_TELEMETRY_DISABLED=1`, a synthetic `NEXT_PUBLIC_CONVEX_URL=https://synthetic-security-fixture.convex.cloud`, the workflow's synthetic Clerk public key/routes and `NEXT_PUBLIC_API_URL=https://api.example.invalid`. No setting authenticates to a real service. Next's generated next-env changes were restored after building.

| Exact command | Actual result |
| --- | --- |
| `pnpm install --frozen-lockfile` after removing only this worktree's dependency directories | Pass; clean complete-workspace install |
| `pnpm dependencies:audit` | Pass: **0 high / 0 critical**, 34 moderate / 5 low; 39 advisory records remain visible |
| `pnpm legacy:test` | Pass: 10 Vitest + 2 Node tests, including the three new helper security checks |
| `pnpm --filter @workspace/backend exec tsc -p convex/tsconfig.json` | Pass, actual offline backend compiler |
| `pnpm --filter widget typecheck`; `pnpm --filter widget build` | Both pass with synthetic configuration |
| `pnpm --filter '@conversations/*' -r --workspace-concurrency=1 build` | Pass |
| `pnpm --filter '@conversations/*' -r --workspace-concurrency=1 typecheck` | Pass |
| `pnpm --filter '@conversations/*' -r --workspace-concurrency=1 lint` | Pass |
| `pnpm services:gate-lint` | Pass |
| `node --test --test-concurrency=1 scripts/test/*.test.mjs` | 55 pass / 5 fail on macOS; all five are existing Linux process-ownership tests described below |
| `node --test --test-concurrency=1 scripts/test/product-entrypoints.test.mjs scripts/test/dependency-security.test.mjs scripts/test/regression-audit.test.mjs` | All 17 pass, including all four product-entrypoint tests |
| `pnpm --filter web test`; `pnpm --filter web typecheck`; `pnpm --filter web lint` | Pass; 44 web tests |
| `pnpm run build --concurrency=1` | Pass; root product build excludes remote Convex/widget targets |
| `pnpm --filter @conversations/shared test` | All 7 pass |
| `pnpm --filter @conversations/service-runtime test` | All 105 pass |
| `pnpm --filter @conversations/voice-provider test` | All 85 pass using synthetic providers |
| `node --test apps/realtime/test/recovery.test.mjs` | All 7 pass |
| `pnpm --filter @workspace/math build` | Pass |
| `pnpm --filter @workspace/ui typecheck` | Fails with the same documented 23 inherited diagnostics; not a pass |
| `pnpm exec prettier --check packages/backend/convex/dependencySecurity.test.js`; `git diff --check` | Pass |

The full harness command remains a failing local result: `scripts/regression/process.mjs` intentionally requires Linux `/proc` and rejects macOS before spawning an owned preparation process. Five `regression-process.test.mjs` cases therefore fail with that platform precondition (concurrent start, preflight cancellation, deadline, cancellation and unavailable group verification). No platform guard or test is weakened. Root must reconcile the required Linux harness and coordinated actual-service/container/browser/CI evidence on the final source before merge; this agent launches no Docker stack or fixed listener and claims no such integration result. Existing test-owned ephemeral loopback listeners are cleaned by their tests.

Private reports remain outside Git and build context (directory 0700, files 0600). Hosted CI, independent review, owner-authentication/media evidence and issue closeout belong to root's final acceptance. The plan remains in progress until that review and gate reconciliation complete.
