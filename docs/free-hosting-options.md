# Free hosting proposal for owner review

Research checked **2026-12-13**, repository base `98e232e`. **No deployable $0 arrangement is verified yet.** OCI Always Free is the strongest conditional candidate; domain/production-auth acceptance and actual access remain gates. This document proposes a review path only. [Architecture](../specs/architecture.md#operations) still names Railway as the initial target; no provider switch, signup, payment authorization, provisioning or implementation has occurred.

## Comparison

| Option          | Current official offering                                                                                                                                                                                                                                                                                                                      | Fit for this repository                                                                                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OCI Always Free | ARM A1: **2 OCPU / 12 GB** total; **200 GB** combined boot/block storage, **20 GB** object storage in Always-Free-only status, **150 Vault secrets**. Compute and free block storage require the tenancy's home region. [Resource documentation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | Proposed single VM, six separate application/data containers plus ingress and bounded diagnostics; two independent PostgreSQL/Redis data volumes. Resource and ARM-image compatibility still need measurement. |
| Railway Free    | $5 recurring usage credit, three services, one 0.5 GB volume; outbound inactivity causes sleep and exhausted credit stops services. Trial/anonymous VMs are time-bounded. [Free plan](https://docs.railway.com/pricing/free-plan)                                                                                                              | Current six-service/two-volume layout does not fit; credit is not an always-on workload guarantee.                                                                                                             |
| Render Free     | No persistent disks for free web services; free PostgreSQL expires after 30 days and free Key Value loses state on restart. [Free limits](https://render.com/docs/free)                                                                                                                                                                        | Fails enduring PostgreSQL/Redis persistence; not a substitute without changing requirements.                                                                                                                   |

OCI capacity may be unavailable. Idle VM reclamation can apply after seven days of low CPU/network/memory utilization; this is not an availability guarantee. [Resource documentation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) Oracle requires card identity verification and may place temporary authorization holds, normally released by the bank in three to five days; free use has no SLA. [FAQ](https://www.oracle.com/cloud/free/faq/) Paid upgrade requires an explicit choice; Oracle says cards are not charged unless the owner elects to upgrade. [Signup documentation](https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm) If even temporary holds are unacceptable, reject this candidate. Do not use trial-only shapes, artificial load, account cycling or a paid fallback.

## Domain and real Clerk blocker

Clerk's current free **Hobby** plan includes a custom domain. [Pricing](https://clerk.com/pricing) Its ordinary production flow requires an owned domain, DNS records, production keys and the owner's OAuth credentials for social sign-in; development users do not copy automatically. Development keys in a `NODE_ENV=production` image would still be development identity evidence. [Clerk deployment guidance](https://clerk.com/docs/guides/development/deployment/production)

Clerk's [Vercel migration guide](https://clerk.com/docs/guides/development/migrating/vercel#choose-your-production-domain) explicitly permits a project's `*.vercel.app` address with limitations such as unavailable Account Portal, unlike its ordinary owned-domain prerequisites. This provider-specific statement establishes no generic OCI/shared-domain exception. The owner must confirm the exact hostname, required CNAMEs, production keys, issuer, redirects and social connection in the actual free instance before hosting approval becomes actionable.

A plausible $0 DNS candidate is an approved `owner.is-a.dev` name: the service is free for developers; its FAQ supports A/AAAA, CNAME/TXT and owner-controlled nested names through reviewed changes, with noncommercial software-development requirements and volunteer approval. [Service](https://is-a.dev/), [DNS/policy FAQ](https://docs.is-a.dev/faq/) This could supply an application A record and separate nested Clerk records, but **Clerk acceptance and every required DNS label are unverified**. Do not assume NS delegation, automatic approval or a paid domain. An already controlled suitable domain with no incremental cost is another owner option.

TLS need not require a purchased certificate: Let's Encrypt is a free CA; Caddy can obtain/renew public-name certificates when DNS, reachable ports 80/443 and persistent certificate storage are configured. [Let's Encrypt](https://letsencrypt.org/getting-started/), [Caddy prerequisites](https://caddyserver.com/docs/automatic-https) A certificate does not resolve Clerk domain eligibility. Without accepted no-cost DNS and a real production Clerk instance, the strict $0 route stays blocked.

## Proposed topology and configuration work

```mermaid
flowchart LR
  Browser[Browser] -->|HTTPS and WSS| Ingress
  subgraph VM[Proposed single Always Free VM]
    Ingress[TLS ingress] -->|UI| Web[Next.js]
    Ingress -->|REST and voice audio| API
    Ingress -->|Application socket| Realtime
    API --> PG[PostgreSQL]
    API --> Redis
    Worker --> PG
    Worker --> Redis
    Realtime --> Redis
    Realtime -->|Private authorization| API
  end
  API -->|Server-owned voice| Gemini
  Worker -->|Server-owned text| Gemini
  Browser -->|Sign-in| Clerk
```

Keep web, API, worker, realtime, PostgreSQL and Redis as separate Compose services on one Linux ARM host. This preserves the [logical boundaries](../specs/architecture.md#responsibilities), while sharing one host creates a common failure domain. Use the existing production `web` and `services` [Docker targets](../Dockerfile), not the development Compose frontend. ARM manifests, native dependencies, build memory and bounded collectors require verification before selection.

Proposed single-origin ingress routes `/v1/connect` to realtime, other `/v1/*` including `/v1/voice/audio` to API, and remaining UI paths to web; retain paths and native Origin headers. Caddy supports WebSocket upgrades, but reloads close sockets by default, so reconnect and timeout behavior must be tested. [Reverse proxy documentation](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#streaming)

Build with the final root HTTPS `NEXT_PUBLIC_API_URL` and production Clerk public key. Configure both public WSS URLs and exact HTTPS authorized parties; internal realtime API must remain a root URL, with private HTTP permitted only after verifying isolation and explicitly enabling its existing flag. [Frontend validator](../apps/web/modules/workspace/config.ts), [realtime validator](../packages/service-runtime/src/realtime-config.ts), [voice validator](../packages/service-runtime/src/voice-config.ts) Preserve server-owned Gemini and the existing verified free provider selection; this research establishes no new model quota. [Architecture](../specs/architecture.md#response-ownership)

Publish only ingress; keep PostgreSQL, authenticated Redis/AOF/noeviction, worker health, internal API routes, metrics and collectors private. Do not introduce proxy trust implicitly. Inject server secrets privately, separate metrics/internal/Clerk credentials, omit ticket queries/cookies/headers/payloads from ingress logs, and bound log retention. The existing [deployment matrix](deployment-readiness.md#configuration-matrix) and [production security checklist](observability.md#production-security-and-observability-acceptance) define the required boundaries. Persistent volumes need encrypted off-VM backups and an isolated restore rehearsal; volume survival is not backup. [Recovery runbook](local-operations.md#backup-and-isolated-restore-rehearsal)

## Decisions and acceptance sequence

1. Owner chooses whether to pursue OCI and accepts the single-host/reclamation risk and card holds. Verify genuine Always Free entitlement, available capacity and complete $0 eligibility, including networking/egress, disks, backups, images and diagnostics; do not authorize signup or upgrade through this report.
2. Owner selects existing no-cost DNS or approves requesting a free name; confirms Clerk production/domain/social-login access and acceptance. Supply only private secret references through an approved channel, never secrets in review text.
3. After explicit provider/configuration approval, prepare a separate reviewed production manifest/ingress/backup proposal; pin source/images, test ARM builds and frozen audit, then provision only authorized capacity. Follow [deployment readiness](deployment-readiness.md#transport-readiness-and-release-sequence).
4. Migrate before admitting writes. Verify real Clerk sign-in, HTTPS and both WSS paths, cross-owner/wrong-Origin/replayed-ticket denial, actual text/voice, independent service restarts, snapshot recovery without duplicate generation, graceful shutdown, private metrics/trace redaction, backup restore and compatible rollback. Record deployed receipts against [operational acceptance](observability.md#production-security-and-observability-acceptance); research and local success do not close #24/#26 or prove production recovery.
