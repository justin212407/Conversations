---
status: done
pr: 72
depends: [redis-snapshot-fencing, authenticated-diagnostics]
specs:
  - specs/behaviors/managed-datastore-profile.md
  - specs/behaviors/observability.md
issues: [64, 24, 26]
---

# Plan: Managed public-TLS datastore profile and no-volume CA delivery

## Scope

Reconcile the observability runbook and database/service-runtime configuration for authenticated public managed-TLS datastores (`#64`), adding strict no-volume `DATABASE_CA_CERT` delivery for API, worker, and `migrate-cli`, and codifying the explicit Valkey backup loss and fail-closed policy.
Keep Railway internal realtime-to-API transport distinct, keep realtime database-free, and leave actual Aiven application database creation, migrations, and deployed verification to `#26`/`#24`.

## Implements

- Managed public-TLS datastore profile: `DATABASE_CA_CERT` validation and strict `verify-full` TLS pool construction across runtime and migrator, runbook profile matrix, credential/capacity bounds, and explicit backup loss / fail-closed semantics.
- Observability: links the managed public-TLS datastore profile from the normative security configuration without weakening private operational/internal listener rules.

## Approach

1. Author and review `specs/behaviors/managed-datastore-profile.md`, the reference in `specs/behaviors/observability.md`, and this plan before code.
2. Add a shared server-only `databasePoolOptions` / `createDatabasePool` helper in `packages/database/src/pool.ts` that validates optional `DATABASE_CA_CERT` (X.509 PEM, <= 64 KiB, literal or escaped `\n`), enforces the strict case-insensitive `sslmode`/`ssl` allowlist and rejects `verify-ca`, `sslrootcert`, unknown, or duplicate TLS params, and builds parsed `pg.PoolConfig` with explicit `{ ca, rejectUnauthorized: true, servername }` so `pg` never overwrites `ssl`.
3. Keep `@conversations/service-runtime` and `apps/realtime` completely free of `@conversations/database`: `loadConfig` accepts optional `DATABASE_CA_CERT` for API/worker and explicitly omits both `DATABASE_URL` and `DATABASE_CA_CERT` for realtime; `createResources(config, { postgres })` accepts an injected `pg.Pool` (failing closed if `DATABASE_CA_CERT` is configured without one); `apps/api/src/index.ts`, `apps/worker/src/index.ts`, and `packages/database/src/migrate-cli.ts` all construct their pools via `createDatabasePool`. Update `.env.example` and `docs/observability.md` with the authenticated public managed-TLS profile, observed Aiven Free controls/limitations, and explicit loss/fail-closed policy.
4. Write real synthetic X.509 TLS tests proving matching-hostname success, wrong-CA rejection, wrong-hostname rejection, invalid/downgraded/duplicate config rejection without secret leaks, and realtime DB omission.
5. Run builds, typechecks, lint, native tests, Linux gates, independent Spec/Standards reviews, separate free Command Code review, and hosted CI on exact head before normal merge.

## Validation

- [x] Specification and plan reviewed and accepted before implementation.
- [x] `DATABASE_CA_CERT` validates X.509 PEM strictly, rejects insecure `sslmode`/`ssl` downgrades and conflicting `sslrootcert`, and reports field-name-only errors without leaking URL passwords or PEM bytes.
- [x] Real TLS tests pass for matching-hostname verification and reject both wrong CA and wrong hostname across runtime and migrator entrypoints; realtime remains database-free.
- [x] `docs/observability.md` explicitly reconciles the authenticated public managed-TLS datastore profile, records Free-tier limitations honestly, documents explicit Valkey backup loss / fail-closed / isolated-restore semantics, and keeps internal Railway transport distinct.
- [x] Service builds, typechecks, lint, unit/integration suites, and Linux gates pass on exact source.
- [ ] PR media, independent/free-model reviews, and required exact-head checks gate normal merge and `#64` tracker reconciliation.

## Risks / unknowns

- `pg`'s `ConnectionParameters` overwrites `config.ssl` when `connectionString` is present; tests must exercise the actual `pg.Pool` / `pg.Client` TLS handshake against a real TLS socket, not only inspect a config object.
- Free-tier managed datastores lack VPC peering, customer-managed KMS, and SLAs; those limitations remain explicitly documented and cannot be papered over.

## Notes

Sequenced cleanly after merged PR #71 (`63359126c8c2d0cad2c2ab2470e5a7c7608fd78b`) to avoid overlapping edits to `packages/service-runtime/src/config.ts` and `docs/observability.md`.
Functional commit `edff8ddd353e5d604cb9e5d09688eca1ba525e37` passed independent Spec (`PASS`), Standards (`PASS`), and separate free Command Code (`APPROVE`) reviews, full native `pnpm services:test` (402/402), build/typecheck/lint/gate-lint, read-only no-volume Aiven Free PostgreSQL 18.7 `SELECT 1` verification, and hosted Linux CI run `49159301575` (`dependencies`, `foundation`, `frontend`).
The final validation item remains unchecked in this pre-merge closeout commit until exact-head closeout reviews, final hosted CI, and normal merge complete; `#24`, `#26`, and `#15` (and permanent Railway Free verification) remain explicitly open pending actual hosted deployment and operator verification receipts.

## Follow-ups

Tracked as `#26`, `#24`, and `#15` (all remaining open, along with permanent Railway Free verification, pending actual hosted deployment and operator verification receipts): dedicated fresh Aiven application database creation, least-privilege role split, explicit 6-migration execution, deployed strict-TLS verification against Aiven, and isolated restore rehearsal.
