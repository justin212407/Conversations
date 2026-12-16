# Cardless free hosting proposal and preview baseline

Research checked **2026-12-15**, rebased onto `main` `2d3ef41` after merged PRs [#65](https://github.com/justin212407/Conversations/pull/65), [#67](https://github.com/justin212407/Conversations/pull/67), [#69](https://github.com/justin212407/Conversations/pull/69), [#71](https://github.com/justin212407/Conversations/pull/71), [#72](https://github.com/justin212407/Conversations/pull/72), and [#73](https://github.com/justin212407/Conversations/pull/73).
**OCI is rejected by the owner's no-card requirement** because its signup requires payment verification and possible holds ([Oracle signup](https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm)).
**ClawCloud** is rejected because its older GitHub monthly-credit offer is invalidated by an official discontinuation notice.
**Koyeb** and **Northflank** require verification/payment and are rejected.

The owner's latest explicit decision is **"Prepare a $0 trial preview; keep Free verification open."**
This authorizes preparing and rehearsing one card-free **$0 Railway Trial preview** sized to recurring-Free limits while keeping permanent Railway Free verification, owner physical microphone verification, and `#24`/`#26`/`#15` closure explicitly open.
It does not authorize a credit card, paid plan, paid inference fallback, artificial credit burning, account cycling, or any security-policy relaxation.
All old Convex deployment data remain untouched; PostgreSQL starts as a fresh workspace.

## Selected cardless topology and verified $0 Trial preview state

| Logical service               | Selected component                                                                                               | Verified state and constraints (2026-12-15, exact `2d3ef41`)                                                                                                                                                                                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web                           | Vercel Hobby full Next.js app (`conversations-slice1`)                                                           | Deployed `7ZWt92pDtoNAniAbur4eZDBibqkc` (`Ready`) at `https://conversations-slice1.vercel.app` (Node 22, `Root Directory: apps/web`); `GET /` redirects `307` -> `/sign-in`; `/__clerk` auto-proxy serves `200` JSON and Clerk JS cleanly.                                                     |
| Identity                      | Existing Clerk app production instance (`/__clerk` auto-proxy)                                                   | Production instance `ins_3NQbLyXrhsjWcDGf5CqzOeYzaQt` (`dmn_3NQbLyffu7lN6otbCmjZvzZJ545`) transitioned to **Verified** after deploy; live browser sign-in issues JWTs with `iss: https://conversations-slice1.vercel.app/__clerk` and `azp: https://conversations-slice1.vercel.app` (PR #73). |
| API, worker, realtime         | Three separate Railway container services (`Dockerfile.services`)                                                | Trial preview `conversations-slice1-preview` in Singapore (`asia-southeast1-eqsg3a`), `defaultPaymentMethod: null`, 0 volumes, each service capped at `1.0 vCPU / 0.5 GB RAM`, `drainingSeconds: 15`, `overlapSeconds: 0`; `worker` has no public domain. Permanent Free remains unverified.   |
| PostgreSQL                    | Aiven Free PostgreSQL 18.7 (`free-1-1gb`)                                                                        | Dedicated `conversations-slice1-pg` (`do-blr1`); Free / $0 / no card; `conversations_preview` provisioned with all 6 migrations (`conv_migrator`), runtime DML-only `conv_runtime` (`42501` DDL/`defaultdb` denials), no-volume `DATABASE_CA_CERT` (`sslmode=verify-full`, PR #72).            |
| Redis-compatible coordination | Aiven Free Valkey 9.1.5 (`free-1`), reconciled by [#64](https://github.com/justin212407/Conversations/issues/64) | Dedicated `conversations-slice1-valkey` (`do-blr1`); Free / $0 / no card; `noeviction`, 311,427,072-byte `maxmemory`, AOF off, frequent local snapshots, 12-hour backups, strict `rediss:` TLS, explicit fail-closed/loss policy accepted in PR #72.                                           |
| Outbound diagnostics          | Grafana Cloud Free (`lavenderhallway3394`, `prod-ap-south-1`)                                                    | Base plan **Cloud Free** ($0, no card, 10K active series / 50 GB traces / 14-day retention); single-stack write-only policy (`metrics:write`, `traces:write`) verified live via PR #71 with all 5 closed metric families, multi-service Tempo traces, and OTLP outage/recovery resilience.     |

```mermaid
flowchart LR
  Browser -->|HTTPS + /__clerk proxy| Web["Vercel Hobby Next.js"]
  Web -->|Clerk FAPI proxy| Clerk["Clerk Production Instance"]
  subgraph Railway["Railway Trial preview (Singapore, <=1 vCPU / 0.5 GB each)"]
    API["API (PUBLIC_PORT 4310 / PORT 4300)"]
    Worker["BullMQ Worker (PORT 4302 only)"]
    Realtime["Realtime (PUBLIC_PORT 4311 / PORT 4301)"]
    Realtime -->|Private authorization on PORT 4300| API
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
  API -.->|Write-only auth OTLP #70| Grafana["Grafana Cloud Free"]
  Worker -.->|Write-only auth OTLP #70| Grafana
  Realtime -.->|Write-only auth OTLP #70| Grafana
```

## Railway Trial preview results and permanent Free capacity finding

Owner sign-in shows verified **Trial ($5 once / 30 days)**, `defaultPaymentMethod: null`, and 28 Trial days remaining as of 2026-12-15.
Current Railway documentation states that Trial ends at 30 days or when trial credits are exhausted, services stop, and the owner manually selects the **Free** plan (`$1.00/month` usage credit) and redeploys ([Free plan](https://docs.railway.com/pricing/free-plan), [access conditions](https://docs.railway.com/pricing/free-plan#full-vs-limited-trial)).
No active-Trial immediate Free switch or uninterrupted automatic transition has been verified.

### Measured Trial preview resource usage and 30-day extrapolation

Over 83.5 minutes of active preview runtime in Singapore (`asia-southeast1-eqsg3a`), including builds, rehearsals, controlled restarts, and OTLP outage/recovery:

- **Actual Trial spend so far:** `$0.0101` out of `$5.00` credit (`defaultPaymentMethod: null`).
- **Measured per-service averages:** `worker` averaged `~150 MB` RAM (`0.1502 GB`) and `0.0168` vCPU; `api` averaged `~124 MB` RAM (`0.1237 GB`) and `0.0275` vCPU; `realtime` averaged `~64 MB` RAM (`0.0637 GB`) and `0.0079` vCPU.
- **Combined 3-service steady-state footprint:** `~338 MB` RAM (`0.3377 GB`) and `0.0522` vCPU.
- **Honest 30-day 24x7 forecast at Railway public rates (`$10/GB-mo` RAM, `$20/vCPU-mo` CPU, `$0.05/GB` egress):**
  - Combined RAM alone projects **`~$3.38/month`**.
  - Polling + active CPU projects **`~$1.04/month`**, and active-window egress extrapolates up to `~$1.08/month` (lower when idle, though 50 ms / 250 ms outbox polling generates continuous small egress).
  - **Total 24x7 continuous 3-service runtime (`~$4.42-$5.51/month`) exceeds Railway's permanent Free `$1.00/month` recurring credit.**
  - Staying within permanent Railway Free (`$1.00/month`) after Trial expiry will require either Railway Serverless / idle-sleep (`sleepApplication`, which conflicts with continuous 50 ms / 250 ms DB polling unless redesigned for event-driven wake) or consolidating services / selecting an alternative permanent-$0 compute topology.

### Region co-location finding

Railway initially placed services in US-West (~240 ms RTT to Aiven Bangalore `do-blr1`), causing `/internal/realtime/redeem` to hit `apps/realtime/src/gateway.ts`'s `2000 ms` timeout (`HTTP 503`).
Relocating all 3 services to Singapore (`asia-southeast1-eqsg3a`) via `multiRegionConfig` reduced warm `GET /v1/me` to `44-57 ms`, `POST /v1/realtime-tickets` to `482-554 ms`, and private-mesh `/internal/realtime/redeem` to `417-435 ms`, enabling reliable live WSS delivery.
Cold/idle Aiven Free PG connections can still exhibit an occasional `1.5-2.0 s` first-request jitter spike before warming.

## PostgreSQL fit, CA delivery, and isolated restore receipt

Dedicated `conversations-slice1-pg` (PostgreSQL 18.7 `free-1-1gb`, `do-blr1`) is verified with explicit Free / $0 / free-forever terms and no card.
Merged [PR #72](https://github.com/justin212407/Conversations/pull/72) (#64) implemented no-volume PEM `DATABASE_CA_CERT` delivery for both runtime and migrator alongside the managed public-TLS profile.
Dedicated database `conversations_preview` passed all six migrations via `conv_migrator`, while runtime role `conv_runtime` is strictly restricted to DML on `public` tables and read-only access to `drizzle.__drizzle_migrations` (verified `42501` permission denials on `public` DDL, `drizzle` writes, and `defaultdb` connect).
An isolated backup/restore rehearsal using matching `pg_dump (PostgreSQL) 18.7` (`50,718` bytes, `sslmode=verify-full` + project CA) and `pg_restore 18.7` into disposable database `conversations_restore_probe` passed `checkDatabaseSchema`, matched exact row counts across all 9 tables + 6 migrations and exact `messages` SHA-256, and cleaned up both the disposable DB and dump file.

## Redis, Valkey recovery, and #64 profile gate

Local snapshot fencing is merged in [PR #65](https://github.com/justin212407/Conversations/pull/65) ([recovery receipt](redis-snapshot-recovery.md)), adding PostgreSQL `transport_tickets` (migration `0005`, six migrations total) so Redis rollback cannot resurrect consumed tickets or undo released grants.
Managed public-TLS profile, strict `rediss:` trust, and explicit backup-loss / fail-closed semantics were reconciled and closed in [PR #72](https://github.com/justin212407/Conversations/pull/72) (#64).
Aiven Free Valkey 9.1.5 (`do-blr1`) provides `noeviction`, `311,427,072`-byte `maxmemory`, AOF off, frequent local snapshots, and 12-hour backups without guaranteed RPO or SLA; lost acknowledged queue work settles via explicit expiry/interruption and ordinary user retry without automatic duplicate inference.

## Hosted rehearsal receipts (security, lifecycle, restarts, diagnostics)

1. **Ingress edge-log privacy canary gate:** Harmless `?ticket=CANARY_*`, `Authorization`, and `Cookie` probes on HTTP and WSS upgrades confirmed Railway `httpLogs` record bare paths (`/v1/connect`, `/v1/voice/audio`) without query strings or headers and leaked zero canaries into `httpLogs` or `deploymentLogs`.
2. **Split operational listeners (merged PR #67 / PR #73):** Public Railway hosts returned `404` on `/health/live`, `/health/ready`, `/metrics`, and `/internal/realtime/redeem` even with spoofed `Forwarded`/`X-Forwarded-*` headers; `/openapi.json` returned `200` omitting all operational/internal routes.
3. **Browser auth, live WSS, and persistence:** Live Clerk `/__clerk` sign-in (`19` proxy requests), cross-owner `404` denials, `401` foreign-Origin and one-use ticket replay rejections on both realtime and voice WSS, 2 WebSocket `ping` heartbeats, 7 live WSS events, real Gemini 3.5 Flash Lite text turns delivered without reload, full reload + conversation list + reopen persistence (`0` console/page errors), and sign-out redirect to `/sign-in` all passed.
4. **Voice WSS and synthetic fixture probe (not physical mic):** Voice admission (`201`), audio-ticket (`201`), WSS `session.ready` (`active`), 16 kHz PCM framing, and live Gemini 3.8 Live Audio `provider.generate` (`4658 ms`) + `voice.finalize` (`371 ms`) succeeded; Gemini 3.5 Flash Lite transcription hit a transient upstream `503 UNAVAILABLE` and failed closed cleanly (`session.failure` `provider_error`, idempotent `POST .../end` `200`).
5. **Controlled one-by-one Railway restarts:** `realtime` logged `runtime.shutdown.started`, closed the active WSS socket with code `1001` (`Reconnect and reconcile`), recovered to `SUCCESS`, and reconnected on a fresh ticket; `worker` restarted cleanly with zero duplicate inference; `api` restarted cleanly with durable history intact.
6. **Grafana Cloud Free diagnostics (merged PR #71):** All five closed metric families (`conversations_operations_total`, `conversations_operation_duration_seconds_*`, `conversations_http_requests_total`, `conversations_http_request_duration_seconds_*`, `conversations_active_connections`) are live across `api`, `realtime`, and `worker` with strictly closed labels; Tempo captured a 15-span, 3-service text turn trace (`a9f25399cacc5620f0137326f205db91`) and 22-span voice trace (`664405ec627ec77c405d3896a767290a`) with zero redaction leaks; and `worker` OTLP outage/recovery kept `/health/ready` green under `401` export failure and immediately resumed export when the write-only token was restored.

## Remaining blocking gates before release acceptance

- **Owner physical microphone check** on the live hosted preview (`https://conversations-slice1.vercel.app`: real spoken turn, heard reply, explicit `Stop`, reload).
- **Permanent Railway Free verification** after natural Trial expiry, including the architectural decision required to fit recurring `$1.00/month` Free compute limits (given measured 24x7 3-service RAM alone is `~$3.38/month`).
- Keep `#24`, `#26`, and epic `#15` explicitly open until all remaining permanent-Free and live physical voice criteria are verified.
