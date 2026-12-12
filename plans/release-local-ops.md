---
status: done
depends: [service-regression, workspace-browser-regression]
specs:
  - specs/architecture.md
  - specs/behaviors/service-regression.md
issues: [26]
pr: 62
---

# Plan: Reproducible local operations

## Scope

Document and rehearse the existing local infrastructure, independent application processes, explicit migrations, and recovery operations without changing runtime or deployment configuration.
This is local operational preparation and rehearsal for `#26`, not production deployment or issue closure.

## Implements

The accepted architecture's persistent local Compose dependencies and independently runnable frontend/API/worker/realtime, and service-regression's separation of synthetic verification from owner credentials and deployment evidence.
No desired runtime behavior changes in this slice.

## Approach

1. Compare scripts, Compose, Dockerfile, example configuration, migration runner, and existing development/diagnostic guides.
2. Publish a local operator runbook with prerequisites, private configuration boundaries, infrastructure-only versus complete-app commands, and independent process entrypoints.
3. Describe bounded restart, PostgreSQL backup/restore, forward migration, and rollback decision procedures, preserving old Convex data.
4. Execute isolated unique-project Compose startup, migration repeatability, independent service restarts, `pg_dump` / isolated `pg_restore`, and compatible-revision rollback rehearsals on merged `main`, recording exact receipts and remaining owner-frontend / cloud limitations honestly.

## Validation

- [x] Commands and configuration expectations audited against committed source without reading real environment files.
- [x] Runbook distinguishes backend foundation, opt-in frontend, synthetic gates, and real owner authentication/provider acceptance.
- [x] Independent process, migration, restart, backup/restore, and rollback instructions exist with destructive boundaries identified.
- [x] Fresh unique-project Compose workspace reaches expected dependency/API/worker/realtime health using private development configuration.
- [x] Clean owner-configured frontend profile signs in and recovers durable history after independent service restart.
- [x] Owned backup restores into a separate fresh project and preserves expected message/operation identities after migrations.
- [x] Rollback/recovery rehearsal establishes a compatible application revision or verified restore procedure.
- [x] Release owner reviews documentation and records actual evidence before closeout.

## Risks / unknowns

Default Compose names, tags, and ports are shared defaults, not automatic per-worktree isolation.
Complete app acceptance needs owner Clerk configuration; live Gemini is separately authorized evidence and is not required for deterministic local checks.
Local Compose backend/migration/restart/backup/restore/rollback rehearsals passed on local `colima` (`29.5.2`) using synthetic RS256 JWTs and `TEXT_PROVIDER=deterministic`. The [owner frontend rehearsal](../docs/owner-compose-verification.md) now verifies real Clerk `--profile frontend` sign-in and durable recovery through all four independent application restarts; deployed production recovery remains open.

## Notes

Original source audit started at `39757767249e574fd7ba4ca3e25afaec3f209126` and was rebased onto merged PR #55 (`1e1bb08c86fc1659a3a71493d0b2ba43ac476152`).
Executed isolated unique-project rehearsals on 2026-12-10 (`conversations-local-ops-rehearsal-a` and `conversations-local-ops-rehearsal-b`, private `0600` env/override files, `TEXT_PROVIDER=deterministic`, synthetic RS256 JWT): fresh setup, 5 migrations (`0000`-`0004`) + idempotent re-migrate, `/health/ready` `200`, empty initial history, Turn 1 write, independent `worker`/`api`/`realtime` restarts, Turn 2 write, `pg_dump -Fc` (`36K`) -> isolated `pg_restore` -> exact 1 conversation / 4 message IDs / 2 operation IDs / 5 migrations preserved + Turn 3 write (6 messages), compatible revision `39757767` rollback reading all 6 messages intact, and clean scoped teardown of disposable resources only.
The 2026-12-13 owner frontend rehearsal at merged source `98e232e109725c24f66472d855442515ed725200` separately verifies real Clerk sign-in, a fresh empty workspace and exact durable identity retention across browser reload/reopen and independent worker/API/realtime/frontend restarts. Both independent review axes pass the evidence, and PR #62 embeds verified current screenshots and two recordings with zero audio tracks. Hosted run 49020591963 at functional head `52b32daf6d28cfff16e47fca55e31754aaa20550` passes all required jobs. Exact-head closeout reviews and renewed CI remain merge gates; production release closeout belongs to #26.

## Follow-ups

Tracked as `#26` - production configuration, deployment, secret handling, and actual deployed recovery evidence.
This runbook does not close `#15`, `#24`, or `#26`.
