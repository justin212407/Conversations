# Cardless free hosting proposal and preview baseline

Research checked **2026-12-13**, rebased onto `main` `cbfaecd` after merged PRs [#65](https://github.com/justin212407/Conversations/pull/65), [#67](https://github.com/justin212407/Conversations/pull/67), and [#69](https://github.com/justin212407/Conversations/pull/69).
**OCI is rejected by the owner's no-card requirement** because its signup requires payment verification and possible holds ([Oracle signup](https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm)).
**ClawCloud** is rejected because its older GitHub monthly-credit offer is invalidated by an official discontinuation notice.
**Koyeb** and **Northflank** require verification/payment and are rejected.

The owner's latest explicit decision is **"Prepare a $0 trial preview; keep Free verification open."**
This authorizes preparing one card-free **$0 Railway Trial preview** sized to recurring-Free limits while keeping permanent Railway Free verification, `#64` managed datastore trust/loss-policy review, and `#24`/`#26` deployed acceptance explicitly open.
It does not authorize a credit card, paid plan, paid inference fallback, artificial credit burning, account cycling, or any security-policy relaxation.
All old Convex deployment data remain untouched; PostgreSQL starts as a fresh workspace.

## Selected cardless topology for the $0 preview

| Logical service               | Selected component                                                                                          | Verified state and constraints                                                                                                                                                                                                                                                                                    |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web                           | Vercel Hobby full Next.js app (`conversations-slice1`)                                                      | Existing Hobby team; assigned verified `conversations-slice1.vercel.app`, 0 deployments, Node 22 and `apps/web` monorepo root pending configuration; no static export.                                                                                                                                            |
| Identity                      | Existing Clerk app production instance (`/__clerk` auto-proxy)                                              | Production instance `ins_3NQbLyXrhsjWcDGf5CqzOeYzaQt` accepted `conversations-slice1.vercel.app` via normal dashboard with no external DNS records required; still **Unverified** until deployed and verified. Merged [PR #69](https://github.com/justin212407/Conversations/pull/69) supplies `/__clerk/:path*`. |
| API, worker, realtime         | Three separate Railway container services                                                                   | Existing verified Trial ($5 / 30 days, no card, 0 projects). Sized to recurring-Free limits: 3 services <=1 vCPU and <=0.5 GB RAM each, 0 volumes; worker has no public domain. Permanent Free selection after Trial expiry remains unverified.                                                                   |
| PostgreSQL                    | Aiven Free PostgreSQL 18.7 (`free-1-1gb`)                                                                   | Dedicated `conversations-slice1-pg` running in DigitalOcean Bangalore (`do-blr1`); explicit Free / $0 / free forever, no card; 1 CPU / 1 GB RAM / 1 GB disk, 20 connections, no VPC/pooler/SLA. App DB and #64 public-TLS profile review remain pending.                                                          |
| Redis-compatible coordination | Aiven Free Valkey 9.1.5 (`free-1`), gated by [#64](https://github.com/justin212407/Conversations/issues/64) | Dedicated `conversations-slice1-valkey` running in `do-blr1`; explicit Free / $0 / free forever, no card; `noeviction`, 311,427,072-byte `maxmemory`, AOF off, frequent local snapshots, 12-hour backups, no VPC/SLA. #64 profile/loss review remains open.                                                       |
| Outbound diagnostics          | Grafana Cloud Free (`lavenderhallway3394`, `prod-ap-south-1`)                                               | Current base plan verified as **Cloud Free** ($0, no card, usage capped to Free limits: 10K active metric series, 50 GB traces/month, 14-day retention) plus temporary 14-day trial boost (must not be relied on). Write-only token, #70 code, and live ingest pending.                                           |

```mermaid
flowchart LR
  Browser -->|HTTPS + /__clerk proxy| Web["Vercel Hobby Next.js"]
  Web -->|Clerk FAPI proxy| Clerk["Clerk Production Instance"]
  subgraph Railway["Railway project: three services (<=1 vCPU / 0.5 GB each)"]
    API["API (PUBLIC_PORT / PORT)"]
    Worker["BullMQ Worker (PORT only)"]
    Realtime["Realtime (PUBLIC_PORT / PORT)"]
    Realtime -->|Private authorization on PORT| API
  end
  Browser -->|HTTPS + voice WSS on PUBLIC_PORT| API
  Browser -->|Application WSS on PUBLIC_PORT| Realtime
  API -->|verify-full TLS| PG["Aiven Free PostgreSQL 18.7"]
  Worker -->|verify-full TLS| PG
  API -->|rediss TLS| Redis["Aiven Free Valkey 9.1.5"]
  Worker -->|rediss TLS| Redis
  Realtime -->|rediss TLS| Redis
  API -->|Server-owned voice| Gemini["Gemini Free Tier"]
  Worker -->|Server-owned text| Gemini
  API -.->|Optional auth OTLP #70| Grafana["Grafana Cloud Free"]
  Worker -.->|Optional auth OTLP #70| Grafana
  Realtime -.->|Optional auth OTLP #70| Grafana
```

## Railway Trial preview versus permanent Free verification

Owner sign-in succeeds in normal Brave and shows verified **Trial ($5 once / 30 days)**, no payment method, no billing history, and initially zero projects.
Current Railway documentation states that Trial ends at 30 days or when trial credits are exhausted, services stop, and the owner manually selects the **Free** plan and redeploys ([Free plan](https://docs.railway.com/pricing/free-plan), [access conditions](https://docs.railway.com/pricing/free-plan#full-vs-limited-trial)).
No active-Trial immediate Free switch or uninterrupted automatic transition has been verified.

- **Authorized now:** prepare and verify one scoped **$0 Railway Trial preview** using the existing card-free Trial, sized strictly to recurring-Free limits (3 services at <=1 vCPU / 0.5 GB RAM each, 0 volumes), with measured CPU, RAM, egress, idle polling, and an explicit stop checkpoint before exhausting credits.
- **Explicitly kept open:** permanent Railway Free verification remains open until natural Trial expiry, manual Free plan selection, redeploy, and measured sustainable usage under recurring Free limits.
- **Prohibited:** no payment card, no paid plan upgrade, no artificial credit burning to reach expiry faster, no account cycling, and no continuous uptime promise.

## PostgreSQL fit and CA delivery

Dedicated `conversations-slice1-pg` (PostgreSQL 18.7 `free-1-1gb`) is running in DigitalOcean Bangalore with explicit Free / $0 / free-forever terms and no card.
Actual `SELECT 1` succeeds with `sslmode=verify-full` and the downloaded project CA, while wrong CA and wrong hostname are rejected.
All six current migrations pass on disposable test databases.
Current [pool limits](../packages/service-runtime/src/resources.ts) and [migrator](../packages/database/src/migrate-cli.ts) total `5 + 5 + 1 = 11` connections (below the 20-connection limit), leaving sequential rollout/admin headroom.
Creating the dedicated empty application database, least-privilege roles, and explicit pre-write migrations remain release steps under `#26`.

Aiven requires trusted CA verification ([Node guidance](https://aiven.io/docs/products/postgresql/howto/connect-node)), and `rejectUnauthorized: false` is forbidden.
Because Railway preview services run with zero volumes, the local absolute `sslrootcert` path used during operator probes is not deployable as-is; a reviewed no-volume CA delivery mechanism for both runtime and migrator must be adopted before rollout (sequenced after `#70` if it touches shared runtime config).

The [worker](../apps/worker/src/text-runtime.ts) polls at 250 ms and [API relay](../apps/api/src/realtime.ts) at 50 ms as legitimate serialized outbox work (nominal ceiling **62.2M polls / 30 days**), not synthetic keepalive.
Neon's 100 CU-hour cap conflicts with continuous polling, so Aiven avoids a risky correctness rewrite; measure actual Railway resource and egress usage before considering any bounded session changes.
Supabase Free Nano (500 MB DB, 5 GB egress/month, pauses after 1 inactive week) remains only a secondary fallback if Aiven becomes unavailable.

## Redis, Valkey recovery, and #64 profile gate

Local snapshot fencing is merged in [PR #65](https://github.com/justin212407/Conversations/pull/65) ([recovery receipt](redis-snapshot-recovery.md)), adding PostgreSQL `transport_tickets` (migration `0005`, six migrations total) so Redis rollback cannot resurrect consumed tickets or undo released grants.

Actual managed probes on dedicated `conversations-slice1-valkey` (Valkey 9.1.5 `free-1`, DigitalOcean Bangalore) pass:

- Strict default public-root `rediss:` TLS with wrong-CA and wrong-hostname rejection.
- Lua execution and BullMQ 6.5 single-job completion.
- Managed ACL denies `CONFIG GET`; `INFO` confirms `noeviction`, `maxmemory` `311,427,072` bytes, and AOF disabled; dashboard confirms frequent local snapshots, TLS enabled, and 12-hour backups (`16:48:32Z` 89-byte initial backup, `16:59:30Z` 213-byte backup).
- All nine transport/queue DUMP/RESTORE rollback tests pass against the managed engines with disposable databases/prefixes.
- One graceful operator power-off/on restored the synthetic Valkey marker while separate PostgreSQL preserved two synthetic completed messages and released-ticket denial, and probe resources were cleaned up.

That graceful cycle does **not** prove abrupt-failure zero loss or a 10-minute RPO: Aiven warns that writes after the latest available backup can be lost, and the 12-hour schedule carries no guaranteed RPO or SLA.
Lost acknowledged queue work settles via explicit expiry/interruption and ordinary user retry without automatic duplicate inference.

Upstash Free (500K commands/month) remains an intermittent-use alternative rather than an always-on BullMQ fit because installed BullMQ 6.5 idle defaults imply ~1,123,200 top-level commands/30 days before client traffic.

## Security, listeners, identity, and diagnostics gates

1. **Managed datastore public-TLS profile (#64):** The current [observability runbook](observability.md#endpoint-and-reachability-matrix) states PostgreSQL and Redis are private-network only. Before application data touches Aiven, `#64` must explicitly review and accept an authenticated public managed-TLS profile (CA delivery, `verify-full`/hostname checks, strict `rediss:` trust, scoped least-privilege credentials/rotation, available Free network controls, backup/persisted-grant protection, connection/memory bounds, and explicit backup loss / fail-closed semantics) while keeping Railway internal realtime-to-API transport distinct.
2. **Split operational listeners (merged PR #67):** [PR #67](https://github.com/justin212407/Conversations/pull/67) ([listener receipt](operational-listener-verification.md)) implements opt-in `PUBLIC_PORT` (product REST/OpenAPI + voice/history WSS) versus `PORT` (private health, protected `/metrics`, internal realtime API auth) so Railway Free's lack of Edge Rules does not expose operational routes. Actual Railway domain targeting, private mesh addressing, and healthcheck routing remain deployment checks.
3. **Vercel + Clerk production identity (merged PR #69):** [PR #69](https://github.com/justin212407/Conversations/pull/69) ([Clerk provider-domain doc](clerk-provider-domain.md)) adds `/__clerk/:path*` to Next.js middleware for Clerk SDK 7.4.1 Vercel production auto-proxy. External free DNS (such as `is-a.dev`) and Render web hosting are no longer required for this route (Render remains only a fallback web option). Actual Vercel production build (Node 22, monorepo root `apps/web`), `/__clerk` proxy verification, Clerk dashboard Verified state, and real personal sign-in/OAuth remain `#26` deployment checks.
4. **Grafana Cloud Free diagnostics (#70 / #24):** Stack `lavenderhallway3394` (`prod-ap-south-1`) runs on base Cloud Free without a card, avoiding a fourth Railway service. [#70](https://github.com/justin212407/Conversations/issues/70) adds optional explicit server-only OTLP authentication and closed five-family metrics export without ambient headers or private `/metrics` exposure. Creating a scoped write-only ingest token (`metrics:write`, `traces:write`) and verifying actual cloud ingestion, PromQL names, retention, and quotas remain `#24`/`#26`.
5. **Ingress edge-log privacy (#24 / #26):** Before sending real tickets, cookies, or content to Railway, harmless ticket-shaped canary traffic must verify whether Railway edge logs strip or expose WebSocket `?ticket=...` query strings, `Authorization` headers, and cookies. Application redaction alone does not prove provider edge privacy.

## Remaining blocking gates before release acceptance

- Complete and merge `#70` (authenticated outbound diagnostics) and reconcile `#64` (managed public-TLS profile, no-volume PG CA delivery, and explicit loss/fail-closed policy).
- Verify Railway edge-log privacy with harmless canaries, provision the dedicated empty Aiven app database with all six migrations, deploy the pinned backend/web artifacts under Free-shaped preview caps, and capture `#24`/`#26` receipts (proxy/auth, TLS/WSS, port isolation, bounded Free-tier Gemini text/voice, controlled restarts, isolated backup/restore, and authenticated diagnostics).
- Keep permanent Railway Free verification and epic `#15` open until every real hosted and post-Trial Free criterion is directly verified.
