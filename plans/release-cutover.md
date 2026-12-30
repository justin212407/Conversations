---
status: in-progress
depends:
  [
    database-transaction-ownership,
    lifecycle-evidence-reconciliation,
    security-schema-legacy,
  ]
specs:
  - specs/architecture.md
  - specs/behaviors/dependency-security.md
issues: [26]
---

# Plan for the Slice 1 workspace cutover

## Scope

Verify the current workspace is independent of Convex and make routine product build and development commands consistent with that boundary.
Keep the widget and backend available during the transition.
Coordinate local Compose and deployed verification with the work that owns those environments.

## Implements

- [Architecture](../specs/architecture.md) defines the current workspace, fresh PostgreSQL, and the retained legacy boundary.
- [Dependency security](../specs/behaviors/dependency-security.md) defines the complete audit scope and retained compatibility contracts.

## Approach

1. Review the [source inventory](../docs/release-cutover-readiness.md), including the redirect routes, manifest graph, offline checks, and legacy consumers.
2. Scope routine build, development, lint, format, and typecheck entry points to the current product (`@conversations/*` and `web`) and enforce that boundary with automated Turbo task-graph tests.
   Explicitly route legacy verification to offline checks (`pnpm legacy:test` and scoped widget offline checks) while preserving retained sources, generated bindings, package audit coverage, and public contracts.
3. In the dedicated local stack (after the entrypoint cutover merges), apply the committed PostgreSQL migrations and verify empty initial history, first write, restart, and durable recovery.
   Hand the clean database, readiness, and migration evidence forward to the deployment work.
4. Record the actual release verification and residual limitations with the production and observability owners before reconciling #26.

## Validation

- [x] Exact-head product build and development task graphs exclude widget and backend tasks and work without Convex configuration.
- [x] Retained widget and backend have an explicit disposition with current offline checks, including a recorded widget build result and any inherited diagnostics.
- [x] A dedicated fresh PostgreSQL database passes migration and readiness, starts with empty history, and retains new writes across service restart.
- [ ] Release evidence records the deployed HTTPS/WSS voice/text lifecycle, proxy and private-network behavior, secret handling, and production diagnostics.

## Risks / unknowns

- Routine product commands now exclude `widget`, `@workspace/backend`, and `@workspace/math`, and automated tests guard that graph; callers invoking unfiltered `turbo` directly still need explicit filters.
- Shared UI (`@workspace/ui`) retains 23 inherited typecheck diagnostics across 9 unused component files and 6 lint warnings, and `apps/widget` retains 13 inherited lint warnings; none of these are reported as passes.
- A production rollback needs a compatible release that preserves writes already admitted by PostgreSQL.
- Local Compose PostgreSQL migration, empty-history, restart, backup/restore, and compatible-revision rollback rehearsals passed using synthetic RS256 backend auth and `TEXT_PROVIDER=deterministic` (see [local operations](../docs/local-operations.md)). The [owner frontend rehearsal](../docs/owner-compose-verification.md) also verifies real Clerk sign-in and exact durable history through all four application restarts. Deployed production cutover criteria remain open.

## Notes

Bounded product-entrypoint implementation verified and merged in PR #55 (`1e1bb08c86fc1659a3a71493d0b2ba43ac476152`): scoped `pnpm build` (with synthetic public web configuration and no Convex configuration), `pnpm typecheck`, `pnpm lint`, `node --test scripts/test/product-entrypoints.test.mjs` (4 tests), `pnpm services:gate-lint`, unit tests for `@conversations/shared` (7), `@conversations/service-runtime` (105), `@conversations/voice-provider` (85), and `web` (44), `pnpm legacy:test` (7 Vitest + 2 Node), and post-fix offline `pnpm --filter widget typecheck` plus `pnpm --filter widget build` (after resolving the single inherited `widget-footer.tsx:27` TS2367 type-only bug).
Dedicated fresh PostgreSQL migration, empty-history, restart recovery, isolated backup/restore, and compatible-revision rollback rehearsals passed on 2026-12-10 against `1e1bb08c86fc1659a3a71493d0b2ba43ac476152` (recorded in [local operations](../docs/local-operations.md)).
The [hosted preview](../docs/hosted-preview-evidence.md) exercised those
boundaries in the cardless Trial. The December 22 generated test and the
December 28 owner physical retest each completed voice, reload and contextual
resume followed by text. Status stays `in-progress` pending the accepted
hosting target and its final lifecycle and operational receipts.
