# Managed public-TLS datastore profile and CA delivery

Deployments on card-free `$0` tiers may use authenticated public managed-TLS datastores instead of private-VPC datastores when every transport, credential, capacity, backup, and fail-closed control below is satisfied.
This profile reconciles the [observability security configuration](observability.md#security-configuration) with external managed PostgreSQL and Redis-compatible Valkey services without weakening certificate verification, collapsing internal service isolation, or claiming provider-unverified controls.
Private Railway internal realtime-to-API transport remains separate from managed datastore connections.

## PostgreSQL no-volume CA delivery and strict TLS

Both application PostgreSQL clients (API and worker) and the explicit migration entrypoint (`migrate-cli`) accept an optional server-only `DATABASE_CA_CERT` configuration variable carrying one or more PEM-encoded trusted CA certificates (literal newlines or escaped `\n` sequences, up to 64 KiB).
Production deployments never inject `DATABASE_URL` or `DATABASE_CA_CERT` into realtime, and `loadConfig("realtime", env)` explicitly strips/omits both fields from realtime `ServiceConfig` (preserving shared local `.env` files while guaranteeing realtime never parses CA bytes or creates a PostgreSQL pool).

When `DATABASE_CA_CERT` is absent or empty, existing `DATABASE_URL` parsing (including local development and mounted `sslrootcert` paths) remains unchanged.
When `DATABASE_CA_CERT` is configured:

- Every certificate block in `DATABASE_CA_CERT` must parse cleanly as a valid X.509 PEM certificate; whitespace-only, malformed, oversized, or non-PEM values fail startup closed with field-name-only errors (`DATABASE_CA_CERT`) and never echo credentials or certificate bytes.
- `DATABASE_URL` must use `postgres:` or `postgresql:` and satisfy a strict case-insensitive TLS parameter allowlist: `sslmode` (if present, at most once) must be `require` or `verify-full` (rejecting `disable`, `allow`, `prefer`, `verify-ca`, `no-verify`, unknown, or duplicate values); `ssl` (if present, at most once) must be `true` or `1` (rejecting `false`, `0`, `no-verify`, unknown, or duplicate values); and any `sslrootcert` parameter (case-insensitive) is rejected.
- Pool options must pass parsed connection fields and an explicit TLS object `{ ca, rejectUnauthorized: true }` (with SNI `servername` for DNS hostnames) rather than forwarding `connectionString` alongside `ssl`, because `pg`'s connection parser otherwise overwrites `ssl` and drops `ca`.
- Certificate chain verification and server hostname verification (`verify-full` semantics) are mandatory; `rejectUnauthorized: false` is forbidden.

## Managed public-TLS datastore profile

An authenticated public managed-TLS datastore deployment must satisfy and record the following controls before receiving application data:

- **PostgreSQL transport and privilege boundary:** Strict CA and hostname verification (`verify-full` via `DATABASE_CA_CERT` or mounted CA), dedicated empty application database, distinct least-privilege runtime role versus explicit migration role, documented credential rotation, and connection budgeting within the provider limit (`API 5 + Worker 5 + Migrator 1 = 11` against a 20-connection ceiling, preserving sequential rollout and admin headroom).
- **Valkey/Redis transport and capacity boundary:** Strict `rediss://` TLS using verified certificate roots and hostname checks, authentication required, `noeviction` eviction policy, and recorded memory limit (observed Aiven Free Valkey 9.1.5: `311,427,072`-byte `maxmemory`, `CONFIG GET` denied by managed ACL, Lua and BullMQ 6.5 compatibility verified).
- **Persisted grants and backup exposure:** PostgreSQL `transport_tickets` stores SHA-256 digests and immutable scope/consumption/release state only (no raw tickets, Clerk JWTs, or transcripts).
  Valkey backups may include short-lived ephemeral delivery/grant entries; record provider encryption and account access controls, and explicitly record absent Free-tier controls (such as no VPC peering, no IP allowlist/private networking, no customer-managed KMS, and no provider SLA) as open limitations rather than claiming them satisfied.
- **Separate internal service boundary:** Adopting authenticated public managed-TLS datastores does not permit public exposure of `/internal/realtime/*`, `/health/*`, or `/metrics`, and does not relax `REALTIME_ALLOW_PRIVATE_HTTP` or `OBSERVABILITY_ALLOW_PRIVATE_HTTP`.

## Explicit loss, rollback, and fail-closed semantics

Snapshot-backed managed Valkey without AOF carries an explicit ephemeral loss bound:

- Observed provider settings (Aiven Free Valkey: AOF off, frequent local snapshots, 12-hour scheduled backups, and possible inactivity power-off) mean writes after the latest available backup can be lost on abrupt failure or power-off.
- A successful graceful power-off/on cycle proves backup restore mechanics only; it does not establish abrupt-failure zero loss, a 10-minute RPO, or a provider SLA.
- Restored consumed tickets and released grants fail closed against PostgreSQL `transport_tickets`; affected clients close, obtain a fresh one-use ticket, and reconcile authoritative PostgreSQL history.
- Lost acknowledged BullMQ text jobs are not silently republished; existing lease expiry marks them explicitly interrupted so the user can perform an ordinary retry without duplicate provider inference.
- Completed operations are fenced by PostgreSQL execution tokens and never re-execute on replayed Valkey jobs.
- PostgreSQL rollback/restore targets an isolated destination with fresh ephemeral Valkey state and explicit verification; old Valkey volumes or snapshots are never blindly reused across a PostgreSQL restore.

## Verification

Unit and local TLS tests must prove with real generated X.509 certificates (no live cloud credentials) that:

- Valid `DATABASE_CA_CERT` (both literal multiline and escaped `\n` PEM) authenticates a matching-hostname TLS listener through both the runtime pool helper and `migrate-cli`.
- Wrong CA and wrong server hostname are rejected with TLS verification errors.
- Malformed `DATABASE_CA_CERT`, oversized values, insecure `sslmode`/`ssl` downgrades, and conflicting `sslrootcert` fail closed before I/O without leaking passwords or PEM bytes.
- Realtime configuration and resources remain database-free.

Actual Aiven application database creation, least-privilege role setup, 6-migration execution, and deployed end-to-end verification remain separate `#26`/`#24` release receipts.
