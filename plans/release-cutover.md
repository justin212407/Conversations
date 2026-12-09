---
status: planned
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

Verify the current workspace is independent of Convex and make routine product build and development commands consistent with that boundary. Keep the widget and backend available during the transition. Coordinate local Compose and deployed verification with the work that owns those environments.

## Implements

- [Architecture](../specs/architecture.md) defines the current workspace, fresh PostgreSQL and the retained legacy boundary.
- [Dependency security](../specs/behaviors/dependency-security.md) defines the complete audit scope and retained compatibility contracts.

## Approach

1. Review the [source inventory](../docs/release-cutover-readiness.md), including the redirect routes, manifest graph, offline checks and legacy consumers.
2. Scope routine build and development entry points to the current product. Explicitly route legacy verification to offline checks. Preserve the retained sources, generated bindings, package audit coverage and public contracts.
3. In the dedicated local stack, apply the committed PostgreSQL migrations and verify empty initial history, first write, restart and durable recovery. Hand the clean database, readiness and migration evidence forward to the deployment work.
4. Record the actual release verification and residual limitations with the production and observability owners before reconciling #26.

## Validation

- [ ] Exact-head product build and development task graphs exclude widget and backend tasks and work without Convex configuration.
- [ ] Retained widget and backend have an explicit disposition with current offline checks, including a recorded widget build result and any inherited diagnostics.
- [ ] A dedicated fresh PostgreSQL database passes migration and readiness, starts with empty history, and retains new writes across service restart.
- [ ] Release evidence records the deployed HTTPS/WSS voice/text lifecycle, proxy and private-network behavior, secret handling and production diagnostics.

## Risks / unknowns

- Generic Turbo commands currently select the retained backend with a remote-capable build. Review the command scope before using those entry points.
- The previous offline widget build reported an inherited footer type error. A current build result is pending.
- A production rollback needs a compatible release that preserves writes already admitted by PostgreSQL. Production cutover criteria remain open pending deployment evidence.
