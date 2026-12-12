---
status: done
depends: [security-schema-legacy]
specs:
  - specs/architecture.md
  - specs/behaviors/service-regression.md
  - specs/behaviors/dependency-security.md
issues: [60]
pr: 61
---

# Plan: Release dependency audit refresh

## Scope

Resolve the newly disclosed retained Convex/helper findings that failed the full-workspace audit in PR #59 (run 49015093584, job 150763206502). Keep every current and retained importer in the unchanged audit, preserve the PostgreSQL workspace and legacy widget/backend interfaces and leave deployed Convex data untouched. No product flow or architecture change is intended.

## Approach

1. Read backend guidance, architecture, regression/security specifications and the completed security migration evidence before editing packages. Record current public advisories and supported package peers. The high findings are convex-helpers 0.1.119 / GHSA-g5c8-w9fp-h5vm (patched 0.1.127) and convex 1.42.0 / GHSA-qw8j-4xj7-6f28 (patched 1.48.0); helpers 0.1.132 also resolves the newly disclosed moderate helper finding.
2. Pin the smallest compatible selected pair: Convex 1.48.0 in backend and widget, convex-helpers 0.1.132 in backend. Helpers requires Convex ^1.46.0; existing Agent 0.2.12 and convex-test 0.0.54 accept this Convex 1.x family. Preserve all other direct versions, the Agent declaration patch, root dependencies, compiler split and audit configuration. Inspect the focused lockfile delta and changed shipped security paths.
3. Install only in the isolated worktree without loading application configuration, then verify a frozen install. Use private 0700/0600 reports outside Git. Do not run remote Convex dev/build/codegen/deploy, load owner secrets, change stored data, activate paid/cloud/provider calls or mutate Docker/network/ports independently.
4. Run a fresh complete-workspace audit with zero high/critical findings and lower severities visible. Run retained offline compatibility tests/backend compiler and widget typecheck/build with synthetic public Convex configuration and telemetry disabled. Run product-entrypoint and relevant harness/service/frontend build, type, lint and unit gates serially; report inherited or unavailable checks honestly. Root coordinates any isolated service/browser/container integration and independent/media/CI acceptance gates before merge.
5. Record exact commands/results, lockfile hash, supported peers and limitations in a scoped evidence document. Commit/push the narrow change for root review. Root owns PR creation, independent review, hosted/local integration reconciliation, journal and final closeout; keep this plan in progress until those gates complete.

## Validation

- [x] Exact compatible patched resolutions and focused lockfile delta verified; root dependencies and scanner unchanged.
- [x] Clean frozen install and fresh whole-workspace audit pass with zero high/critical findings.
- [x] Offline legacy contracts, backend compiler and retained widget type/build gates verified without remote work or old-data mutation.
- [x] Relevant portable product/service/frontend gates pass, with exact limitations documented.
- [x] Root independently reviews the final source and completes integration/media/CI evidence before merge and plan closeout.

## Risks / unknowns

Public advisories can change after a successful scan. Declared compatible peers do not prove runtime/component compatibility; existing offline fixtures remain required. Installation must preserve already-locked unrelated versions and optional peers. No offline result claims a Convex deployment, live authentication/provider acceptance or hosted CI pass.

## Implementation checkpoint

The [scoped verification record](../docs/release-dependency-refresh.md) records the exact supported pins, lockfile hash, shipped security checks, three new offline helper behavior tests and actual local commands. The complete audit passes with zero high/critical findings and visible lower severities. Retained backend/widget checks pass. The macOS harness's five Linux-only failures are reconciled by hosted run 49017176640 at functional head `dc2a3552de48b67cdce39f1754e92f9e73e561d0`: all 60 harness cases, service/container/shutdown regression and 12 real-service browser integration cases pass, alongside required dependencies/frontend jobs. Shared UI's documented 23 inherited diagnostics remain visible.

Independent specification and standards reviews pass the functional change; actual separate Command Code `stealth/glyph-cluster:free` approves exact `dc2a355`, with matching requested/actual model, successful `end_turn` and no tool calls. PR #61 embeds the actual local audit receipt screenshot and labelled unchanged-primary-flow recording. Rendered remote assets were verified before temporary media deletion. This documentation-only closeout preserves every functional file; renewed exact-head reviews and required CI remain the normal merge gate.

## Follow-ups

Tracked as #26/#24/#15: hosting, deployed lifecycle/security/operational evidence and final slice acceptance. Lower-severity audit findings and pre-existing shared UI diagnostics remain visible; this bounded remediation changes no threshold or retained application contract.
