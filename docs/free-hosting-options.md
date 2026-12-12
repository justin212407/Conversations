# Cardless free hosting proposal for owner review

Research checked **2026-12-13**, source `f628ee0`, revising proposal `5d2defe`. **OCI is rejected by the owner's no-card requirement**: its signup requires payment verification/possible holds. [Oracle signup](https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm) The composition below has documented cardless components and preserves six logical services plus the real BullMQ worker. It is a credible intermittent-use proposal requiring network/recovery review, not an implemented deployment or monthly uptime promise. [Architecture](../specs/architecture.md) still names Railway initially; nothing has been provisioned or reconfigured.

## One concrete candidate

| Logical service       | Proposed recurring-free component                       | Verified constraints                                                                                                                                                                                                                                                                   |
| --------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web                   | Render Free full Next.js web service, not static export | No card; server-side Next supported. [Render offer](https://render.com/articles/platforms-with-a-real-free-tier-for-developers-in-2026#render), [Next guide](https://render.com/docs/deploy-nextjs-app)                                                                                |
| API, worker, realtime | Three separate Railway Free container services          | No card; exactly three services/project, each up to 0.5 GB RAM; $5 monthly shared usage. Actual background workers need no public domain. [Free plan](https://docs.railway.com/pricing/free-plan), [worker guide](https://railway.com/guides/run-cron-jobs-background-workers-railway) |
| PostgreSQL            | Neon Free                                               | No card/time limit; 1 GB/project, 100 CU-hours and 5 GB egress monthly; compute sleeps after five idle minutes. Quota suspension retains data. [Pricing](https://neon.com/pricing), [plan behavior](https://neon.com/docs/introduction/plans)                                          |
| Redis                 | Claimed/account-owned Upstash Free, native TCP          | No card; one database, 250 MB, 500K commands and 10 GB bandwidth/month. Do not use its unclaimed three-day anonymous database. [Payment rule](https://upstash.com/docs/common/account/add-payment-method), [limits](https://upstash.com/pricing/redis)                                 |

```mermaid
flowchart LR
  Browser -->|HTTPS| Web[Render Next.js]
  subgraph Railway[Railway project: three separate services]
    API
    Worker[BullMQ worker]
    Realtime
    Realtime -->|Private authorization| API
  end
  Browser -->|HTTPS and voice WSS| API
  Browser -->|Application WSS| Realtime
  API --> PG[Neon PostgreSQL]
  Worker --> PG
  API --> Redis[Upstash Redis TCP/TLS]
  Worker --> Redis
  Realtime --> Redis
  API -->|Server-owned voice| Gemini
  Worker -->|Server-owned text| Gemini
  Browser -->|Sign-in| Clerk
```

Render grants **750 shared web-service hours/workspace/month**, sleeps after 15 minutes without inbound HTTP/WebSocket traffic and wakes on a request, typically taking about a minute. Without payment details, exhausted allowances suspend services/builds instead of purchasing more. Its free web services cannot receive private-network traffic. [Free behavior](https://render.com/docs/free) Railway sleeps after outbound inactivity; existing queue/database activity can prevent sleep. Credit exhaustion stops services until renewal; this proposal promises no continuous uptime. [Free behavior](https://docs.railway.com/pricing/free-plan)

Railway's freshly retrieved Free page explicitly says no card; that confirms the published offer, **not this owner's eligibility/access**. New users start on a trial; limited verification can restrict outbound access. Confirm ordinary Free selection and Gemini/database connectivity without supplying a card; stop if verification demands one. No signup was attempted. [Access conditions](https://docs.railway.com/pricing/free-plan#full-vs-limited-trial)

## Redis and cold recovery are substantive gates

Upstash documents BullMQ over password-authenticated TLS TCP, blocking commands, connection-oriented Pub/Sub and atomic Lua; REST is not a replacement for the existing ioredis transport. [BullMQ integration](https://upstash.com/docs/redis/integrations/bullmq), [BLPOP](https://upstash.com/docs/redis/commands/list/blpop), [SUBSCRIBE](https://upstash.com/docs/redis/commands/pub-sub/subscribe), [EVAL](https://upstash.com/docs/redis/commands/scripting/eval) Persistence is always enabled and eviction defaults disabled; TLS is enabled and credentials are generated. [Durability](https://upstash.com/docs/redis/features/durability), [eviction](https://upstash.com/docs/redis/features/eviction), [security](https://upstash.com/docs/redis/features/security) This establishes a candidate, not tested BullMQ 6.5.0/lease/Lua compatibility or equivalence to the local AOF configuration.

Free Upstash commands exceeding the allowance fail, throttling can add latency, and about 30 days of inactivity triggers deletion, with a documented pre-deletion backup/console restore path. [FAQ](https://upstash.com/docs/redis/help/faq) Ordinary restart durability therefore does not establish unattended long-term retention. Measure actual idle commands, recovery and restored-grant fencing; no artificial keepalive or automatic paid upgrade.

If that lifecycle is unacceptable, [Aiven Free Valkey](https://aiven.io/docs/products/valkey/concepts/valkey-free-tier) is a cardless, non-expiring Redis-compatible candidate with backups, idle power-off and no VPC. Its [persistence configuration](https://aiven.io/docs/products/valkey/reference/advanced-params) offers RDB snapshots rather than AOF. This changes engine/recovery assumptions and requires a separately approved compatibility/loss-bound assessment; it is not silently substituted here.

The [worker](../apps/worker/src/text-runtime.ts) schedules PostgreSQL handoffs every **250 ms** (up to four attempts/second before backpressure); the [API event relay](../apps/api/src/realtime.ts) also polls every **50 ms**. Healthy continuous polling prevents five-minute Neon idle and Railway outbound-idle sleep. At 0.25 CU, 100 CU-hours buys **400 active hours (~16.7 days)**; 30 continuously active days require **180 CU-hours**, before autoscaling. [Neon calculation](https://neon.com/docs/introduction/plans#compute) Changing only the worker is insufficient.

Propose a separate reviewed API+worker idle/admission/wake issue, or initially use explicit operator-started bounded sessions with graceful stops and visible unavailability. Queue arrival alone does not wake an arbitrary sleeping worker. Prove pending-outbox survival, cold admission, expired-lease fencing and no duplicate generation. Do not add artificial keepalive, disguise a worker as a web service, substitute cron/functions or silently discard recovery polls.

## Security and identity remain blocking

Railway supplies private project networking and HTTPS/WebSocket ingress. [Private mesh](https://docs.railway.com/networking/private-networking), [ingress](https://docs.railway.com/networking/public-networking/specs-and-limits) Route voice at API `/v1/voice/audio` and application sockets at realtime `/v1/connect`, preserving Origin; build web with the final root HTTPS API URL and Clerk public key. [Validators](../packages/service-runtime/src/realtime-config.ts), [voice](../packages/service-runtime/src/voice-config.ts), [web](../apps/web/modules/workspace/config.ts)

The [normative transport contract](../specs/behaviors/observability.md#security-configuration) permits authenticated internal HTTPS; private HTTP needs verified trust. The stronger **runbook** [reachability checklist](observability.md#endpoint-and-reachability-matrix) says PostgreSQL/Redis are “Private network only” and internal/operational routes must be internet-unreachable. No equivalent universal managed-datastore prohibition was found in the cited specification. Public TLS/password endpoints are authenticated public transport, not anonymous access or a private network.

Review an explicit managed-service runbook profile: certificate-validated TLS, least-privilege credentials/rotation, verified available network restrictions and protected persisted grants/backups. Upstash lists encryption at rest under paid Prod Pack; protecting persisted bearer grants therefore needs an explicit decision. [Security](https://upstash.com/docs/redis/features/security) Retain private Railway realtime-to-API transport; explicitly review any authenticated public-HTTPS alternative. Existing [API](../apps/api/src/app.ts)/realtime operational routes share public listeners, so private metrics/health need route/listener separation or verified ingress restrictions. Private collector capacity also remains unverified. No runbook/specification change is made here.

Railway independently records edge HTTP requests. [Platform logs](https://docs.railway.com/observability/logs) Provider confirmation and canary evidence must establish ticket-query/header/cookie exclusion, secret injection, private scraping/collector access and bounded retention; application redaction alone cannot prove edge privacy. Retain immutable source/image/build receipts, encrypted backups and isolated restore under the existing [production checklist](observability.md#production-security-and-observability-acceptance).

Clerk Hobby includes custom domains without a card, but production requires appropriate DNS, live keys and owner OAuth credentials. [Pricing](https://clerk.com/pricing), [production setup](https://clerk.com/docs/guides/development/deployment/production) Official shared-domain guidance conflicts: the [Vercel migration guide](https://clerk.com/docs/guides/development/migrating/vercel#choose-your-production-domain) permits limited `*.vercel.app` use; this proves nothing about Render/other shared domains. [is-a.dev](https://is-a.dev/) offers free developer names with reviewed nested A/CNAME/TXT records, but allocation and Clerk acceptance remain unverified. [DNS/policy](https://docs.is-a.dev/faq/) Development keys inside a production image are not production identity acceptance.

## Decision and bounded next step

Northflank's two-service/two-job/one-database Sandbox and Koyeb require payment verification: rejected. [Northflank](https://northflank.com/pricing), [Koyeb](https://www.koyeb.com/docs/faqs/pricing) Render has no free worker type or durable free Redis; Redis Cloud Free disables persistence. [Render limits](https://render.com/docs/free), [Redis persistence](https://redis.io/docs/latest/operate/rc/databases/configuration/data-persistence/) Vercel now offers real Hobby Docker/BullMQ Daemons, but quotas stop them and inbound health/metrics access is unsupported; it is not an automatic improvement. [Daemon limits](https://vercel.com/docs/daemons/limits)

**Owner decision:** review this cardless composition's managed-service network profile and bounded-use/idle-wake design; retaining the current private-only runbook leaves that topology unresolved. Before signup/deployment: confirm cardless access, operational reachability, Redis retention, budgets and production Clerk/DNS. Then review configuration, freeze artifacts, migrate dedicated PostgreSQL and verify real text/voice, both WSS paths, foreign-owner/Origin denial, quota/cold starts, independent restarts, private diagnostics and restore/rollback. Preserve PostgreSQL authority and free-tier hard stops; no paid fallback, account cycling or new Gemini quota is claimed.
