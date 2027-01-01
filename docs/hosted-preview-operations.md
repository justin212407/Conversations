# Cardless hosted preview operations

This is the December 2026 Trial-preview procedure for the separate API, worker and realtime services, Vercel frontend, Aiven datastores and Grafana diagnostics.
See the [dated evidence and unresolved release gates](hosted-preview-evidence.md).
It does not establish permanent Free capacity or authorize a payment method, paid inference, or continuous Trial operation.

## Configuration boundary

Build backend services with `Dockerfile.services` and web from `apps/web` with Node 22.
Pin the reviewed commit for each artifact; retain the previous compatible source/deployment identifiers.
Do not build from a dirty checkout containing operator files.
Keep secrets in provider secret stores, never build arguments, images, PR media, browser bundles or terminal output.

| Component        | Required secret/configuration scope                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API              | PostgreSQL runtime `DATABASE_URL` and `DATABASE_CA_CERT`; `REDIS_URL`; `CLERK_JWT_ISSUER_DOMAIN`, verifier key/secret and `CLERK_AUTHORIZED_PARTIES`; `REALTIME_INTERNAL_SECRET`; free Gemini key; `VOICE_PUBLIC_URL` and `REALTIME_PUBLIC_URL`. |
| Worker           | PostgreSQL runtime URL/CA; Redis; Gemini text key/model; shared queue prefixes. No public domain.                                                                                                                                                |
| Realtime         | Redis; `REALTIME_API_URL` / `REALTIME_INTERNAL_SECRET`; `CLERK_AUTHORIZED_PARTIES` and `REALTIME_PUBLIC_URL`. No PostgreSQL, Gemini or Clerk secret key.                                                                                         |
| One-off migrator | Dedicated migration-role database URL and CA, used only for the explicit migration invocation. Never distribute that role to runtime services.                                                                                                   |
| Web              | `NEXT_PUBLIC_API_URL` and Clerk publishable key at build time; required Clerk server secret only in server runtime scope. No datastore, Gemini or internal realtime credentials.                                                                 |
| Diagnostics      | Optional server-only OTLP endpoints and stack-scoped write-only authorization; no diagnostic credentials in browser code or lookup-child environments.                                                                                           |

PostgreSQL uses `DATABASE_CA_CERT` and strict CA/hostname verification; do not combine that mode with a host-specific `sslrootcert` file path.
Valkey uses authenticated `rediss:` with verified certificate roots and hostname.
API/worker pools are five connections each; one migrator leaves headroom under the observed 20-connection limit.
The [shared environment parser](../packages/service-runtime/src/config.ts), [realtime parser](../packages/service-runtime/src/realtime-config.ts), [voice parser](../packages/service-runtime/src/voice-config.ts), [Clerk verifier](../apps/api/src/auth.ts) and [migration entrypoint](../packages/database/src/migrate-cli.ts) define the source contracts; the table summarizes scopes rather than a complete deploy manifest.

## Listener and health mapping

| Service  | Private operations `PORT` | Public application `PUBLIC_PORT` | Start command                      |
| -------- | ------------------------- | -------------------------------- | ---------------------------------- |
| API      | 4300                      | 4310                             | `node apps/api/dist/index.js`      |
| Realtime | 4301                      | 4311                             | `node apps/realtime/dist/index.js` |
| Worker   | 4302                      | unset                            | `node apps/worker/dist/index.js`   |

The preview used `HOST=::`, private `http://api.railway.internal:4300`, and explicit `REALTIME_ALLOW_PRIVATE_HTTP=true` for that verified private hop only.
Public domains target the application ports, never operations ports.
Readiness is checked at `/health/ready` on the private operations `PORT`; readiness is an admission check, not proof of continued uptime.
Any platform health-check integration must reach that private listener without publishing it.
Keep `/internal/realtime/*`, `/health/*` and `/metrics` off public ingress.
Keep forwarded headers untrusted and preserve exact Origin/Clerk issuer checks.
PR #74 adds bounded `REALTIME_API_TIMEOUT_MS` (default 5000 ms) and the configured health timeout; do not hide datastore/network failures with unbounded timeouts.

The historical Trial caps were 1 vCPU / 0.5 GB per service, zero volumes, 15-second drain grace and no overlapping deployment.
Those limits do not imply the combined workload fits recurring Free credit.

## Explicit migration and rollout

1. Verify current provider plan, remaining credit, zero payment method, free Gemini access, and ownership of the target environment. For a generated-input rehearsal, establish isolated Clerk authentication before resuming backends. Keep a bounded test window and a pause step ready.
2. Review source/artifact/configuration changes and record the previous compatible deployment identifiers. Verify the dedicated application database and strict TLS trust without printing connection strings.
3. In a protected one-off operator environment, inject the **migration-role** URL/CA and run the built entrypoint:

   ```sh
   node packages/database/dist/migrate-cli.js
   ```

   Require success and matching migration hashes before admitting API or worker. Repeating the explicit migrator is safe; independently configuring every service to race a migration is not release coordination.

4. Inject only each service's runtime-scoped configuration. Start API and worker, verify private readiness/schema, then realtime (whose readiness includes API access), then the correctly built web artifact.
5. Verify public TLS, REST and both WSS routes, exact origins/account boundaries, one-use tickets, private endpoint rejection and edge-log redaction. Send harmless canaries before fresh sensitive traffic on a changed ingress.
6. Run voice, Stop, reload, reopen and a new voice session that recalls prior context. Confirm both Stop requests settle and text can continue. Compare the ordered completed messages and their identities across reads. Match the positive playback acknowledgements to the final frames. Inspect closed diagnostic labels and content and credential redaction. Record separately whether an owner used the physical microphone and heard replies.

## Bounded resume and pause

The owner previously authorized a $0 Trial preview and bounded testing. Restore the paused backend state after each test unless a sustainable continuous deployment has been explicitly accepted.
Before resuming, inspect each service's current deployment state and plan rather than blindly recreating the project or credentials.
Use the existing provider redeploy controls, preserving source/configuration, region, caps, secret references and domain-port mapping.
Record which deployment actually becomes ready; do not promise a fixed cold-start duration.

After the test, stop intake and use the provider's deployment-stop/remove action for **only these three preview services**.
Observe their terminal deployment states and absence of running replacements; record the stop time and provider usage state.
Do not delete service configuration, domains, datastores, owner rows or old Convex data.
HTTP 404/502 alone cannot prove billing has stopped; verify provider state.
Do not use keepalive traffic, artificial credit exhaustion, or account cycling to work around free-tier limits.

## Railway Free transition

After natural Trial expiry, check the workspace Plans page and select Free when
available before redeploying. Confirm the actual plan badge, recurring credit and
billing-cycle reset, lack of a payment method, and the provider's policy for
stopping services when credit runs out.
Railway chooses the region for Free services without a volume and enables idle
sleep. Record the assigned region, private API reachability, outbound datastore
and Gemini access, and cold starts. Measure usage for the representative
workload, including worker polling, diagnostics and persistent connections that
can keep services awake. Release acceptance still requires sustainable usage
within the allowance and a complete source-pinned deployed lifecycle. [Free plan and Trial transition](https://docs.railway.com/pricing/free-plan#trial) · [Idle sleep](https://docs.railway.com/deployments/serverless)

Capture the candidate, usage and acceptance results in the
[Railway Free qualification record](railway-free-qualification.md).

## Restart, rollback and recovery

- Restart one service at a time. Observe readiness, bounded SIGTERM/drain, socket closure, fresh-ticket reconnection and authoritative PostgreSQL history. Confirm worker operation/message counts do not duplicate completed inference.
- Roll back only to a reviewed schema-compatible source/image/configuration. Restore its public build-time frontend settings where needed. Keep current PostgreSQL history and run its normal readiness/migration-hash checks; never reverse data or delete migration history to force a green check.
- Railway's deployment rollback restores the previous image, settings and variables while retained. Redeploying from deployment history after image expiry rebuilds with the original variables. After a credential rotation, rebuild from the reviewed compatible source and deploy with current runtime-scoped secret references. Verify strict TLS and readiness before resuming intake. [Railway image retention and rollback](https://docs.railway.com/pricing/plans#image-retention-policy)
- The [local operations guide](local-operations.md) contains the exercised compatible-revision rollback and dump/restore workflow. Hosted rollback on a new target remains a separate candidate check.
- Use PostgreSQL-major-compatible `pg_dump`/`pg_restore`, strict TLS and restricted dump permissions. Restore into an isolated disposable database; verify migration hashes, table counts and content hashes before any explicit cutover. Remove only the disposable probe/dump after verification. Never overwrite the live database as a rehearsal.
- After PostgreSQL restore, use fresh isolated ephemeral Valkey state. Snapshot-backed Valkey can lose acknowledged coordination work; completed history and ticket consumption remain PostgreSQL-owned. Reconcile with new tickets and explicit user retry, not automatic duplicate inference.

## Diagnostics and handoff

Use the [observability acceptance runbook](observability.md#production-security-and-observability-acceptance) for the selected candidate: five metric families, causal text/completed-voice traces, private endpoint access, retention, controlled collector outage/recovery, bounded shutdown and secret-safe evidence.
Record the actual base Free entitlement and retention independently of temporary trial boosts.
Rotating a token means replacing only the scoped server references, verifying recovery, then revoking the old token without copying it into evidence.

Record date, candidate revision/deployment mapping, commands/results, physical-test confirmation, quota usage, cleanup and remaining limits.
Update #24/#26/#15 from that evidence. A paused Trial rehearsal does not close permanent-production acceptance.
