# Cardless free hosting proposal and preview baseline

Evidence reconciled **2026-12-21** on `main` `42eb50b5`, including merged PRs [#71](https://github.com/justin212407/Conversations/pull/71), [#72](https://github.com/justin212407/Conversations/pull/72), [#73](https://github.com/justin212407/Conversations/pull/73), and [#74](https://github.com/justin212407/Conversations/pull/74).
The initial hosting research and rehearsal below were recorded December 15; the longer cost window and backend pause were recorded December 16.
The [preview evidence](hosted-preview-evidence.md) and [operations runbook](hosted-preview-operations.md) distinguish those historical results from pending release acceptance.
**OCI is rejected by the owner's no-card requirement** because its signup requires payment verification and possible holds ([Oracle signup](https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm)).
**ClawCloud** is rejected because its older GitHub monthly-credit offer is invalidated by an official discontinuation notice.
**Koyeb** and **Northflank** require verification/payment and are rejected.

The owner's latest explicit decision is **"Prepare a $0 trial preview; keep Free verification open."**
This authorized preparing and rehearsing one card-free **$0 Railway Trial preview**, with recurring-Free fit as a verification goal. Measurement recorded a $4.70/month forecast; actual recurring-plan entitlement and sustainable hosting, owner physical microphone verification, and `#24`/`#26`/`#15` closure remain open.
It does not authorize a credit card, paid plan, paid inference fallback, artificial credit burning, account cycling, or any security-policy relaxation.
All old Convex deployment data remain untouched; PostgreSQL starts as a fresh workspace.

**Last recorded operational state:** all three Railway preview deployments were deliberately paused on December 16 to preserve credit.
The Vercel frontend remains a separate deployment; a December 21 HEAD check returned 200 for `/sign-in` and 404 for the API's expected `/openapi.json` route.
That is not a current provider billing or health receipt.
Do not resume the preview merely to keep a demo URL warm.
Core implementation is merged; sustainable hosting and completed deployed voice acceptance remain open.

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

## Railway Trial preview results and recurring entitlement gate

Owner sign-in shows verified **Trial ($5 once / 30 days)**, `defaultPaymentMethod: null`, and 28 Trial days remaining as of 2026-12-15.
The historical December 15 operator notes interpreted the recurring **Free** allowance as `$1.00/month`, with natural Trial expiry, manual Free selection and redeploy still unverified. That pricing interpretation was stale and must not be treated as the current offer or actual project entitlement ([Free plan](https://docs.railway.com/pricing/free-plan), [access conditions](https://docs.railway.com/pricing/free-plan#full-vs-limited-trial)).
The December 21 primary-source recheck finds **$5 recurring resource credit per month**, a $0 plan with no card requirement. The [December 4 changelog](https://railway.com/changelog/2026-12-04-free-plan-5-dollars) explicitly increased Free credit from $1 to $5 and states existing Free workspaces receive it automatically. The [Free plan documentation](https://docs.railway.com/pricing/free-plan) lists one project with up to three services, 1 vCPU / 0.5 GB each, private networking and Railway-provided domains. Free does not offer region choice or custom container-service domains; Vercel frontend/custom identity routing is a separate concern.

The documentation describes resource usage stopping at the cap and manual Free selection/redeploy after Trial expiry. Actual eligibility/activation for this Trial project, effective limits and region are still unverified. No active-Trial immediate Free switch or uninterrupted automatic transition has been verified.

### December 15 short-window usage (superseded for planning below)

Over 83.5 minutes of active preview runtime in Singapore (`asia-southeast1-eqsg3a`), including builds, rehearsals, controlled restarts, and OTLP outage/recovery:

- **Actual Trial spend so far:** `$0.0101` out of `$5.00` credit (`defaultPaymentMethod: null`).
- **Measured per-service averages:** `worker` averaged `~150 MB` RAM (`0.1502 GB`) and `0.0168` vCPU; `api` averaged `~124 MB` RAM (`0.1237 GB`) and `0.0275` vCPU; `realtime` averaged `~64 MB` RAM (`0.0637 GB`) and `0.0079` vCPU.
- **Combined 3-service steady-state footprint:** `~338 MB` RAM (`0.3377 GB`) and `0.0522` vCPU.
- **Honest 30-day 24x7 forecast at Railway public rates (`$10/GB-mo` RAM, `$20/vCPU-mo` CPU, `$0.05/GB` egress):**
  - Combined RAM alone projects **`~$3.38/month`**.
  - Polling + active CPU projects **`~$1.04/month`**, and active-window egress extrapolates up to `~$1.08/month` (lower when idle, though 50 ms / 250 ms outbox polling generates continuous small egress).
  - **Total 24x7 continuous 3-service runtime forecast: `~$4.42-$5.51/month`.** The original comparison against `$1.00/month` is historical and does not establish current recurring-plan fit.
  - If verified recurring capacity cannot sustain the workload, a reviewed change in lifecycle/topology or another host may be needed. No such change is accepted here. Continuous 50 ms / 250 ms polling complicates idle sleeping and must not be bypassed with artificial traffic or unreviewed wake behavior.

The longer December 16 window (`1057.6` minutes since project creation) recorded total usage cost of `$0.1151`, about `0.3019 GB` combined RAM and `0.0258` vCPU.
Its 30-day extrapolation was **`$4.70`** (`$3.02` RAM, `$0.52` CPU, `$1.17` egress, rounded).
This supersedes the shorter window for planning, but remains an extrapolation rather than a future bill or an uptime guarantee.
Against the current documented **$5** allowance, the **$4.70** forecast may fit with only about **$0.30/month** headroom. The earlier short-window upper estimate of $5.51 also shows uncertainty. This does not prove sustained capacity under owner use, builds, restarts or bursts. Verify actual project entitlement, cap behavior and usage before accepting continuous Free operation. No service consolidation or polling rewrite is required merely by the stale $1 comparison.
Railway App Sleeping was not an effective idle strategy for the continuously active preview; a private-only worker also needs a legitimate wake/lifecycle design.
Neither consolidation nor event-driven wake is implemented or accepted by this report.

### Region co-location finding

Railway initially placed services in US-West (~240 ms RTT to Aiven Bangalore `do-blr1`), causing `/internal/realtime/redeem` to hit `apps/realtime/src/gateway.ts`'s `2000 ms` timeout (`HTTP 503`).
Relocating all 3 services to Singapore (`asia-southeast1-eqsg3a`) via `multiRegionConfig` reduced warm `GET /v1/me` to `44-57 ms`, `POST /v1/realtime-tickets` to `482-554 ms`, and private-mesh `/internal/realtime/redeem` to `417-435 ms`, enabling reliable live WSS delivery.
Cold/idle Aiven Free PG connections can still exhibit an occasional `1.5-2.0 s` first-request jitter spike before warming.
PR #74 subsequently made the internal realtime API timeout configurable (`REALTIME_API_TIMEOUT_MS`, default `5000`, bounded `100..10000`) and wired the configured health timeout; this is a bounded transport correction, not permission to ignore readiness failures.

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
4. **Voice WSS and synthetic fixture probe (not physical mic):** Voice admission (`201`), audio-ticket (`201`), WSS `session.ready` and 16 kHz PCM input framing worked. Provider/finalization spans were observed, but the actual session ended `failed` / `provider_error` after transcription returned `503 UNAVAILABLE`: **zero output audio frames/bytes and no playback acknowledgement**. Idempotent `POST .../end` returned `200`. This is a partial admission/failure-path receipt, not completed hosted voice, durable transcript, context-resume or hearing acceptance.
5. **Controlled one-by-one Railway restarts:** `realtime` logged `runtime.shutdown.started`, closed the active WSS socket with code `1001` (`Reconnect and reconcile`), recovered to `SUCCESS`, and reconnected on a fresh ticket; `worker` restarted cleanly with zero duplicate inference; `api` restarted cleanly with durable history intact.
6. **Grafana Cloud Free diagnostics (merged PR #71):** All five closed metric families (`conversations_operations_total`, `conversations_operation_duration_seconds_*`, `conversations_http_requests_total`, `conversations_http_request_duration_seconds_*`, `conversations_active_connections`) were observed across `api`, `realtime`, and `worker` with strictly closed labels; Tempo captured a 15-span, 3-service text turn trace and 22-span voice failure trace with zero redaction leaks. Worker OTLP outage/recovery kept `/health/ready` green under `401` export failure and resumed export when the write-only token was restored. These are dated rehearsal results, not a current ingestion/retention assertion after the services were paused.

## December 21 compute recheck

No accepted or provisioned sustainable route has been verified within the current contract.
Research is ongoing; Railway Free must be qualified against its current $5 terms, and the alternatives below are a dated subset, not an exhaustive finding that no free host can work.
The recheck used provider-owned sources; it did not create accounts or change the deployed services.

| Candidate           | Primary-source finding                                                                                                                                                                                                                                                       | Result for this application                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Serv00              | [Free offer](https://www.serv00.com/) lists 512 MB RAM, 15 processes, three port reservations and 3 GB disk; [Node documentation](https://docs.serv00.com/Node.js/) lists Node 22 and Passenger idle shutdown; [WWW Proxy](https://docs.serv00.com/WWW/#proxy) supports WSS. | Qualification candidate only: daemon/restart policy, peak resources, outbound Aiven ports, Gemini access and private endpoint isolation remain unverified. Shared-host localhost is not automatically tenant-private ([Redis warning](https://docs.serv00.com/Redis/)). [Terms](https://www.serv00.com/terms-of-service/) prohibit automated account creation; any signup must be completed legitimately by the owner, with manual review and no assumed acceptance. |
| CT8                 | [Registration](https://www.ct8.pl/offer/create_new_account) reports the server user limit has been reached.                                                                                                                                                                  | No available onboarding path was established.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Render              | [Free documentation](https://render.com/docs/free) shares 750 instance hours across the workspace, excludes incoming private networking and provides no native free background worker.                                                                                       | Does not preserve the current three continuously running service/private-boundary contract. Recasting workers as public web services or changing availability needs an explicit reviewed design.                                                                                                                                                                                                                                                                     |
| Northflank / Koyeb  | The checked [Northflank pricing](https://northflank.com/pricing) requires a valid payment method; [Koyeb FAQ](https://www.koyeb.com/docs/faqs/pricing) requires card verification/authorization.                                                                             | Excluded by the owner's no-card/no-holds constraint.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Hugging Face Spaces | [Networking documentation](https://huggingface.co/docs/hub/spaces-overview) restricts outbound destination ports to 80, 443 and 8080.                                                                                                                                        | Existing Aiven custom TLS ports are not supported without a new proxy/architecture; none is proposed as an implicit workaround.                                                                                                                                                                                                                                                                                                                                      |

A Serv00 experiment would first need a reviewed shared-host operating/security profile and legitimate owner signup, then finite TLS/job/pubsub/WSS/Gemini/OTLP, cross-tenant isolation, crash/restart and capacity checks.
It is not an adopted deployment or a promise of permanent availability.
An explicitly on-demand demo is a different availability contract and requires the owner's decision; it must not be silently substituted for production acceptance.

## Free names and the Conversations brand

The product name remains **Conversations**. No new hostname has been registered,
reserved or verified; community-name examples do not establish availability.
A free subdomain is conditional use beneath another operator's namespace, not an
owned registrable domain with guaranteed renewal or transfer rights.

| Option                  | Fit and remaining human/DNS requirements                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing provider names | Keep the working Vercel frontend and Railway-generated backend names for qualification. Vercel supports frontend custom domains, but current Railway Free container services do not attach custom domains ([Vercel domains](https://vercel.com/docs/domains), [Railway Free](https://docs.railway.com/pricing/free-plan)). This is already a free URL, not ownership of a separate domain.                                                                                                                            |
| `name.is-a.dev`         | A possible noncommercial developer-project subdomain with reviewed DNS records and Vercel support ([requirements](https://docs.is-a.dev/quickstart/), [records](https://docs.is-a.dev/domain-structure/)). Its [terms, section 6](https://github.com/is-a-dev/register/blob/main/TERMS_OF_SERVICE.md) oppose AI-created registration PRs: the owner must author and submit a legitimate request manually. Maintainer approval and exact DNS/Clerk compatibility remain unverified; full NS delegation is not assumed. |
| `name.eu.org`           | Free delegated subdomain with external nameservers and human approval ([procedure](https://nic.eu.org/register.html), [policy](https://nic.eu.org/policy.html)). Current approval timing/admission is unverified; do not make launch depend on an assumed immediate allocation.                                                                                                                                                                                                                                       |
| `name.js.org`           | Reviewed JavaScript-project subdomain; [Vercel/CNAME hosts](https://github.com/js-org/js.org/wiki/3rd-party-hosts) are supported. New NS delegation is not available, so full nested DNS/Clerk record control must not be assumed ([registration](https://js.org/), [NS policy](https://raw.githubusercontent.com/js-org/js.org/master/ns_active.js)).                                                                                                                                                                |
| DuckDNS                 | Free IP-based dynamic naming with A/AAAA and TXT updates, not general CNAME/zone delegation ([supported API](https://www.duckdns.org/spec.jsp)). It does not by itself fit arbitrary Vercel/Clerk DNS requirements or provide hosting/TLS.                                                                                                                                                                                                                                                                            |

The immediate recommendation is to qualify existing Railway under the corrected
$5 offer and keep the current frontend/auth hostname. A later free frontend name
can coexist with Railway backend names; it does not require renaming the product
or silently migrating the Clerk issuer. Any chosen name needs actual DNS control,
certificate, OAuth redirect, authorized-origin and Clerk proxy checks before use
([Clerk production](https://clerk.com/docs/guides/development/deployment/production)).

The wider compute recheck also found conditional
[Wispbyte](https://wispbyte.com/blog/free-hosting-comparison) and
[Simafri](https://www.simafri.com/uk/free-vps/) offers. Neither is adopted: process
supervision/ingress/isolation remain unverified, and Simafri additionally requires
domain eligibility, selection and sponsorship duties. A finite provider search
cannot establish that no free route exists.

## Remaining blocking gates before release acceptance

- **Completed hosted voice and contextual resume**, followed by the owner's physical microphone/hearing check: real spoken turn, heard reply, explicit `Stop`, reload/list/reopen and a fresh voice-session context question. The earlier failed synthetic turn does not satisfy this.
- **Sustainable no-payment hosting:** if retaining Railway, verify natural Trial expiry, manual Free selection/redeploy and actual recurring entitlement, then demonstrate sustainable usage under the documented $5 allowance (the longer window projects total runtime at `~$4.70/month`, before any future workload increase). Verify Free-region latency against bounded realtime deadlines and private networking; the Trial Singapore placement does not prove Free placement. If another route is accepted, record its capacity/lifecycle evidence and explicitly disposition the Railway-only gate. Any architecture or availability change needs review before implementation.
- Keep `#24`, `#26`, and epic `#15` explicitly open until all remaining sustainable-hosting and live physical voice criteria are verified.
- Reconcile the reviewed target configuration, deploy/restart/migration/rollback/recovery runbooks and final public release evidence. The current Trial procedure is documented separately; no production checkbox is newly checked by this report.
