# Cardless free hosting proposal for owner review

Research checked **2026-12-13**, source `f628ee0`, revising proposal `0fd5234`. **OCI is rejected by the owner's no-card requirement**: its signup requires payment verification/possible holds. [Oracle signup](https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm) Prefer reviewing **Aiven Free PostgreSQL** before changing outbox polling. The cardless composition preserves six logical services and BullMQ, but still needs access/security/budget verification. [Architecture](../specs/architecture.md) still names Railway initially; nothing has been provisioned or reconfigured.

## One concrete candidate

| Logical service       | Proposed recurring-free component                       | Verified constraints                                                                                                                                                                                                                                                                                                                                        |
| --------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web                   | Render Free full Next.js web service, not static export | No card; server-side Next supported. [Render offer](https://render.com/articles/platforms-with-a-real-free-tier-for-developers-in-2026#render), [Next guide](https://render.com/docs/deploy-nextjs-app)                                                                                                                                                     |
| API, worker, realtime | Three separate Railway Free container services          | No card; exactly three services/project, each up to 0.5 GB RAM; $5 monthly shared usage. Actual background workers need no public domain. [Free plan](https://docs.railway.com/pricing/free-plan), [worker guide](https://railway.com/guides/run-cron-jobs-background-workers-railway)                                                                      |
| PostgreSQL            | Aiven Free PostgreSQL                                   | Explicitly no card/time limit; fixed 1 CPU / 1 GB RAM / 1 GB disk, backups and networking included; no published 100 CU-hour meter. 20 connections, no pooler/VPC, one free PostgreSQL service/organization. [Free resources](https://aiven.io/docs/products/postgresql/concepts/pg-free-tier), [included costs](https://aiven.io/free-postgresql-database) |
| Redis                 | Claimed/account-owned Upstash Free, native TCP          | No card; one database, 250 MB, 500K commands and 10 GB bandwidth/month. Do not use its unclaimed three-day anonymous database. [Payment rule](https://upstash.com/docs/common/account/add-payment-method), [limits](https://upstash.com/pricing/redis)                                                                                                      |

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
  API --> PG[Aiven PostgreSQL]
  Worker --> PG
  API --> Redis[Upstash Redis TCP/TLS]
  Worker --> Redis
  Realtime --> Redis
  API -->|Server-owned voice| Gemini
  Worker -->|Server-owned text| Gemini
  Browser -->|Sign-in| Clerk
```

Render grants **750 shared web-service hours/month**, sleeps after 15 idle minutes and wakes on requests (~1 minute). With no payment method, allowance exhaustion suspends services/builds; free web services cannot receive private-network traffic. [Free behavior](https://render.com/docs/free) Railway sleeps after outbound inactivity; existing queue/database activity can prevent sleep. Credit exhaustion stops services until renewal; this proposal promises no continuous uptime. [Free behavior](https://docs.railway.com/pricing/free-plan)

Railway publishes no-card Free; **owner access remains unverified**. Trial verification can restrict outbound access. Confirm Free/Gemini/database access without a card; stop otherwise. [Access conditions](https://docs.railway.com/pricing/free-plan#full-vs-limited-trial)

## PostgreSQL fit before polling changes

Aiven supplies standard PostgreSQL; validate actual migrations and session advisory locks on its direct connection. Current [pool limits](../packages/service-runtime/src/resources.ts) and [migrator](../packages/database/src/migrate-cli.ts) total 5+5+1=11 connections, below 20; reserve rollout/admin headroom. Its free offer is for small projects, not high-traffic production/SLA use, and inactive services can power off. [Offer](https://aiven.io/free-postgresql-database)

Aiven’s [Node guidance](https://aiven.io/docs/products/postgresql/howto/connect-node) requires trusted CA verification. Both existing entrypoints accept `DATABASE_URL`; locked pg-connection-string 2.14.1 supports `sslmode=verify-full&sslrootcert=<mounted-CA-path>`. This can be **configuration-only**, subject to mounted-file and real certificate/hostname-failure tests. Do not use `rejectUnauthorized:false`. [Driver SSL](https://node-postgres.com/features/ssl), [parser source](https://github.com/brianc/node-postgres/blob/master/packages/pg-connection-string/index.js)

**Supabase fallback:** [Free Nano](https://supabase.com/docs/guides/platform/compute-and-disk) is $0/month without a published 100 CU-hour meter: 500 MB database, 5 GB organization egress/month, two active-project slots, pause after one inactive week. [Pricing](https://supabase.com/pricing) Primary pages checked did not explicitly settle cardless onboarding; confirm a separate free slot without touching the owner’s existing project. Use direct IPv6 or **IPv4 session pooler**, never transaction pooling for the [migration’s session advisory lock](../packages/database/src/migrate.ts). Both modes require verified TLS. [Connection semantics](https://supabase.com/docs/guides/database/connecting-to-postgres) Disable unused [Data API exposure](https://supabase.com/docs/guides/api/securing-your-api#disable-the-data-api); retain Clerk/application authorization.

The [worker](../apps/worker/src/text-runtime.ts) polls at 250 ms and [API relay](../apps/api/src/realtime.ts) at 50 ms, with serialized backpressure: legitimate outbox work, not synthetic keepalive. Nominal ceilings total **62.2M polls/30 days**. Supabase’s 5 GB [egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress) permits only ~80 bytes/poll at that ceiling, before other traffic; measure wire usage. Aiven includes networking, but Railway still meters its own resources/egress and outbound polling prevents sleep. No monthly availability guarantee follows.

Neon’s 100 CU-hours permits 400 hours at 0.25 CU versus 180 CU-hours for 30 continuous days. [Calculation](https://neon.com/docs/introduction/plans#compute) Aiven avoids that compute-meter incentive for a risky idle/wake rewrite. **Retain correctness polls initially**; measure idle/busy costs and cold recovery first. If later needed, separately review bounded operator sessions or genuine wake/admission adaptation without dropping outbox, leases or BullMQ.

## Redis and recovery

Upstash documents BullMQ over password-authenticated TLS TCP, blocking commands, connection-oriented Pub/Sub and atomic Lua; REST is not a replacement for the existing ioredis transport. [BullMQ integration](https://upstash.com/docs/redis/integrations/bullmq), [BLPOP](https://upstash.com/docs/redis/commands/list/blpop), [SUBSCRIBE](https://upstash.com/docs/redis/commands/pub-sub/subscribe), [EVAL](https://upstash.com/docs/redis/commands/scripting/eval) Persistence is always enabled and eviction defaults disabled; TLS is enabled and credentials are generated. [Durability](https://upstash.com/docs/redis/features/durability), [eviction](https://upstash.com/docs/redis/features/eviction), [security](https://upstash.com/docs/redis/features/security) Verify BullMQ 6.5.0/lease/Lua behavior and local AOF equivalence.

Free Upstash commands exceeding the allowance fail, throttling can add latency, and about 30 days of inactivity triggers deletion, with a documented pre-deletion backup/console restore path. [FAQ](https://upstash.com/docs/redis/help/faq) Measure commands, retention/recovery and restored-grant fencing; no artificial keepalive or paid upgrade.

If that lifecycle is unacceptable, [Aiven Free Valkey](https://aiven.io/docs/products/valkey/concepts/valkey-free-tier) is a cardless, non-expiring Redis-compatible candidate with backups, idle power-off and no VPC. Its [persistence configuration](https://aiven.io/docs/products/valkey/reference/advanced-params) offers RDB snapshots rather than AOF. Approve engine/recovery compatibility and loss bounds before substitution.

## Security and identity remain blocking

Railway supplies private project networking and HTTPS/WebSocket ingress. [Private mesh](https://docs.railway.com/networking/private-networking), [ingress](https://docs.railway.com/networking/public-networking/specs-and-limits) Route voice at API `/v1/voice/audio` and application sockets at realtime `/v1/connect`, preserving Origin; build web with the final root HTTPS API URL and Clerk public key. [Validators](../packages/service-runtime/src/realtime-config.ts), [voice](../packages/service-runtime/src/voice-config.ts), [web](../apps/web/modules/workspace/config.ts)

The [normative transport contract](../specs/behaviors/observability.md#security-configuration) permits authenticated internal HTTPS; private HTTP needs verified trust. The stronger **runbook** [reachability checklist](observability.md#endpoint-and-reachability-matrix) says PostgreSQL/Redis are “Private network only” and internal/operational routes must be internet-unreachable. No equivalent universal managed-datastore prohibition was found in the cited specification. Public TLS/password endpoints are authenticated public transport, not anonymous access or a private network.

Review an explicit managed-service runbook profile: certificate-validated TLS, least-privilege credentials/rotation, verified available network restrictions and protected persisted grants/backups. Upstash lists encryption at rest under paid Prod Pack; protecting persisted bearer grants therefore needs an explicit decision. [Security](https://upstash.com/docs/redis/features/security) Retain private Railway realtime-to-API transport; explicitly review any authenticated public-HTTPS alternative. Existing [API](../apps/api/src/app.ts)/realtime operational routes share public listeners, so private metrics/health need route/listener separation or verified ingress restrictions. Private collector capacity also remains unverified. No runbook/specification change is made here.

Railway independently records edge HTTP requests. [Platform logs](https://docs.railway.com/observability/logs) Provider confirmation and canary evidence must establish ticket-query/header/cookie exclusion, secret injection, private scraping/collector access and bounded retention; application redaction alone cannot prove edge privacy. Retain immutable source/image/build receipts, encrypted backups and isolated restore under the existing [production checklist](observability.md#production-security-and-observability-acceptance).

Clerk Hobby includes custom domains without a card, but production requires appropriate DNS, live keys and owner OAuth credentials. [Pricing](https://clerk.com/pricing), [production setup](https://clerk.com/docs/guides/development/deployment/production) Official shared-domain guidance conflicts: the [Vercel migration guide](https://clerk.com/docs/guides/development/migrating/vercel#choose-your-production-domain) permits limited `*.vercel.app` use; this proves nothing about Render/other shared domains. [is-a.dev](https://is-a.dev/) offers free developer names with reviewed nested A/CNAME/TXT records, but allocation and Clerk acceptance remain unverified. [DNS/policy](https://docs.is-a.dev/faq/) Development keys inside a production image are not production identity acceptance.

## Decision and bounded next step

Northflank's two-service/two-job/one-database Sandbox and Koyeb require payment verification: rejected. [Northflank](https://northflank.com/pricing), [Koyeb](https://www.koyeb.com/docs/faqs/pricing) Render has no free worker type or durable free Redis; Redis Cloud Free disables persistence. [Render limits](https://render.com/docs/free), [Redis persistence](https://redis.io/docs/latest/operate/rc/databases/configuration/data-persistence/)

**Owner decision:** review Aiven PostgreSQL and the managed-service network/CA profile first; private-only runbook requirements remain unresolved until explicitly reconciled. Before signup/deployment: confirm cardless access, operational reachability, Redis retention, budgets and production Clerk/DNS. Then review configuration, freeze artifacts, migrate dedicated PostgreSQL and verify real text/voice, both WSS paths, foreign-owner/Origin denial, quota/cold starts, independent restarts, private diagnostics and restore/rollback. Preserve PostgreSQL authority and free-tier hard stops; no paid fallback, account cycling or new Gemini quota is claimed.
