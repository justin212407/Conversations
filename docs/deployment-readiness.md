# Deployment readiness

Assessment: 2026-12-10, source `39757767249e574fd7ba4ca3e25afaec3f209126`.
This is a static deployment investigation and implementation handoff for [#26](https://github.com/justin212407/Conversations/issues/26), not a deployment receipt.
[Architecture](../specs/architecture.md) and [transport/diagnostics requirements](../specs/behaviors/observability.md) remain authoritative.
Prior local lifecycle evidence does not establish hosted behavior.

## Decision and blockers

Railway remains the initial target.
No accessible, owner-authorized target with verified zero expenditure currently exists.
Do not activate billing, purchase resources, create credentials, provision a trial or switch providers as a consequence of this document.
AWS has not been investigated or configured.

Directly retrieved [Railway Free documentation](https://docs.railway.com/pricing/free-plan) now lists $5 recurring monthly usage, three services per project and one 0.5 GB volume.
This supersedes stale search snippets showing $1, consistent with the [December 4 announcement](https://railway.com/changelog/2026-12-04-free-plan-5-dollars).
The separately offered trial provides $5 once for 30 days and five services; it is not enduring free capacity.
The straightforward repository topology needs six long-running services (web/API/worker/realtime/PostgreSQL/Redis), two persistent volumes and potentially separate diagnostic infrastructure.
It exceeds documented Free service/storage limits before usage is estimated.
[Volume limits](https://docs.railway.com/volumes/reference) confirm one Free volume versus three Trial volumes.
Combining processes, moving databases elsewhere or dropping persistence would be a separately reviewed architecture decision, not an implicit workaround.

Free services sleep after outbound inactivity; queue polling, live sockets and database connections can prevent sleep.
Monthly credit exhaustion stops services.
Thus recurring free credit is neither an always-on guarantee nor proof that this workload costs $0.
Signup/access, plan entitlements, outbound provider access and a viable topology must be established before deployment.
No paid fallback is authorized.

## Provider-neutral runtime boundary

| Unit       | Existing artifact and responsibility                                                              | Deployment requirement / gap                                                                                                                                                                                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web        | Docker `web` (via `web-builder`); `apps/web` Clerk UI, REST client, application and voice sockets | Production Next build/start target added in root `Dockerfile` with non-root `node` runtime and configurable `HOST`/`PORT`; local `frontend` dev target retained for `docker-compose.yml`. Public API origin and Clerk publishable key must be passed as build args; local synthetic `colima` build and `/sign-in` startup verification passed, while cloud/target deployment verification remains pending. |
| API        | Docker `services`; `node apps/api/dist/index.js`                                                  | Public HTTPS REST plus WSS `/v1/voice/audio`; private PostgreSQL/Redis; server-only Clerk verification, Google key and internal secret.                                                                                                                                                                                                                                                                    |
| Worker     | Same image; `node apps/worker/dist/index.js`                                                      | Persistent BullMQ process, private database/Redis, outbound Gemini; private health listener, no product public domain.                                                                                                                                                                                                                                                                                     |
| Realtime   | Same image; `node apps/realtime/dist/index.js`                                                    | Public WSS `/v1/connect`, private API and Redis. No database URL/client or provider key.                                                                                                                                                                                                                                                                                                                   |
| Migrate    | Same image; `node packages/database/dist/migrate-cli.js`                                          | Explicit single release step against PostgreSQL, successful exit before API/worker rollout. Not another permanent process.                                                                                                                                                                                                                                                                                 |
| PostgreSQL | Local `postgres:17-alpine`, named volume                                                          | Authoritative history; persistent `/var/lib/postgresql/data`, private authenticated access and separately verified backup/restore procedure.                                                                                                                                                                                                                                                               |
| Redis      | Local `redis:7.4-alpine`, named volume                                                            | Private authenticated access; retain AOF and `noeviction`; persistent `/data`. Redis is not final history, but losing coordination still affects recovery.                                                                                                                                                                                                                                                 |

The backend `services` target uses Node 22, pnpm 10.4.1, frozen install, compiled packages and a non-root `node` runtime.
It includes migration SQL through the database package.
The root `Dockerfile` now defines explicit `services` (production backend), `frontend` (local development server targeted by `docker-compose.yml`), `web-builder` and `web` (final non-root production Next.js `next start` target) stages so an untargeted build never ships `next dev` or `NODE_ENV=development`.
For platforms whose Dockerfile builder accepts a custom `dockerfilePath` without a multi-stage `--target` option (such as Railway), the repository also provides `Dockerfile.services`, a standalone mirror of the `services` stage that builds the three backend services as non-root `USER node` without changing `Dockerfile`'s final `web` target.
The `web-builder` and `web` stages copy only the workspace packages required by `apps/web` (`packages/typescript-config`, `packages/eslint-config`, `packages/ui`, `packages/shared`, `apps/web`), exclude `apps/widget` and `packages/backend`, accept only `NEXT_PUBLIC_*` build arguments (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL`, and optional `NEXT_PUBLIC_SENTRY_DSN` left empty by default) with no server secrets (including server-only `SENTRY_DSN`) or default credentials, and run as non-root `USER node` with configurable `HOST` and `PORT`.
Existing Compose uses development mode, local passwords, loopback ports and local origins while explicitly targeting `services` and `frontend`; it is not a production manifest.
`.dockerignore` excludes environment files (`**/.env*` except `.env.example`), `docs/local-change-log.md`, `.commandcode` and private working artifacts.
Static packaging checks in `scripts/test/deployment-packaging.test.mjs` enforce these stage, build-arg, secret-exclusion, Compose-target and `.dockerignore` boundaries.

[Next.js public environment variables](https://nextjs.org/docs/app/guides/environment-variables) are inlined at build time.
A production web artifact must be built for the intended root HTTPS origin and Clerk publishable key; changing runtime variables alone does not retarget browser code.
Because `apps/web/next.config.mjs` does not enable standalone output, the `web` runtime stage copies the built `.next` output along with the required pnpm workspace runtime dependencies and `@conversations/shared` / `@workspace/ui` artifacts owned by `node:node` for `next start`.
Local synthetic `colima` build and `/sign-in` startup verification passed for the `web` and `services` targets, while cloud/target deployment verification remains pending.

## Configuration matrix

Values below name contracts, not actual credentials.
Populate only through an approved secret store after target authorization; never copy an owner's local environment into documentation or images.

| Settings                                                                                                        | Consumers                                      | Timing / policy                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, sign-in/up paths, optional `NEXT_PUBLIC_SENTRY_DSN` | Web                                            | Build-time browser values; API must be a root HTTPS origin in production, and optional browser diagnostics DSN stays empty unless an authorized destination exists (`SENTRY_DSN` stays server-only).                                          |
| `CLERK_SECRET_KEY`                                                                                              | Web server; API when using remote verification | Runtime secret; never public build arguments. API alternatively supports `CLERK_JWT_KEY`.                                                                                                                                                     |
| `CLERK_JWT_ISSUER_DOMAIN`, `CLERK_AUTHORIZED_PARTIES`                                                           | API; origin allowlist also realtime            | Exact HTTPS issuer and explicit frontend origins. Configure the matching Clerk deployment and redirects after domains are known.                                                                                                              |
| `NODE_ENV=production`, `HOST`, `PORT`                                                                           | Web, API, worker, realtime                     | Runtime; bind reachable interfaces and provider-assigned port. Local `0.0.0.0` must be checked against target private IPv6 requirements.                                                                                                      |
| `DATABASE_URL`                                                                                                  | API, worker, migrator                          | Private authenticated PostgreSQL connection; verify TLS/CA requirements of selected database. Never realtime/browser.                                                                                                                         |
| `REDIS_URL`                                                                                                     | API, worker, realtime                          | Same private deployment; `rediss:` supported. Existing option conversion does not forward arbitrary URL query options.                                                                                                                        |
| `REALTIME_INTERNAL_SECRET`                                                                                      | API and realtime                               | Shared server-only 43-256 character base64url credential; distinct from operational metrics credential.                                                                                                                                       |
| `REALTIME_PUBLIC_URL`                                                                                           | API and realtime                               | Explicit `wss://<realtime>/v1/connect`. Browser obtains ticket/URL through API; legacy `NEXT_PUBLIC_REALTIME_URL` is not the workspace transport authority.                                                                                   |
| `REALTIME_API_URL`                                                                                              | API config loader and realtime                 | Explicit root HTTPS internal API URL, or HTTP only with justified `REALTIME_ALLOW_PRIVATE_HTTP=true`. The API loads the same validator even though realtime makes the calls.                                                                  |
| `VOICE_PUBLIC_URL`                                                                                              | API                                            | Explicit `wss://<api>/v1/voice/audio`; API owns both REST and voice upgrade on its listener.                                                                                                                                                  |
| `GOOGLE_GENERATIVE_AI_API_KEY`                                                                                  | API voice and worker text                      | Existing authorized free-tier provider only. No billing activation, fresh key or inference implied.                                                                                                                                           |
| `TEXT_PROVIDER`, `GEMINI_MODEL`, `TEXT_GENERATION_TIMEOUT_MS`, `TEXT_QUEUE_PREFIX`                              | Worker                                         | Production Gemini; deterministic provider rejected. Text model is configurable; voice model is separately selected inside provider implementation. Check actual existing project/model quota without assuming hosting credit funds inference. |
| `REALTIME_REDIS_PREFIX`, `VOICE_REDIS_PREFIX`, heartbeat/access-check fields                                    | Relevant API/realtime consumers                | Keep shared names and defaults consistent per environment; avoid collisions with other deployments.                                                                                                                                           |
| `HEALTH_TIMEOUT_MS`, `SHUTDOWN_TIMEOUT_MS`, `LOG_LEVEL`                                                         | Backend processes                              | Defaults 1500 ms, 10000 ms, info; platform termination grace must exceed shutdown budget.                                                                                                                                                     |
| `METRICS_BEARER_TOKEN`, trace endpoint/sample ratio/private flag                                                | Backend processes only                         | Optional diagnostics, separately scoped credential; absent exporter is valid. Production evidence remains #24/#26.                                                                                                                            |

## Transport, readiness and release sequence

Railway documents [public TLS and domains](https://docs.railway.com/networking/public-networking), [WebSocket support](https://docs.railway.com/networking/public-networking/specs-and-limits) and [private encrypted networking](https://docs.railway.com/networking/private-networking).
These are platform capabilities, not observations of this application.
The API needs both REST and voice upgrades routed; realtime needs its own upgrades.
Observe valid certificates, Origin rejection and reconnect behavior on actual domains before acceptance.

Backend Fastify construction does not enable `trustProxy`; preserve the default untrusted forwarded-header boundary.
There is no proxy-trust environment toggle to invent.
Any requirement to consume forwarded client/protocol information needs a bounded accepted code/spec change and tests against the actual trusted hop.
Public TLS can terminate at an edge while explicit internal HTTP is allowed only inside a verified private network.
Private flags do not relax public WSS or URL syntax.
Keep database, Redis, worker health and collectors off public ingress; restrict internal API routing at the ingress where supported in addition to the existing secret checks.

A concrete compatibility question remains: [Railway's library guidance](https://docs.railway.com/networking/private-networking/library-configuration) recommends `family: 0` for BullMQ/ioredis dual-stack private Redis.
`redisConnectionOptions` in `packages/service-runtime/src/config.ts` (consumed by `packages/service-runtime/src/resources.ts`, `apps/worker/src/index.ts`, `apps/worker/src/text-runtime.ts` and `apps/realtime/src/gateway.ts`) reconstructs connection options from `hostname`, `port`, `username`, `password`, `pathname` and `rediss:` TLS only.
It omits `family` and does not forward `REDIS_URL` query parameters, so appending `?family=0` to the URL will not implement that advice.
Verify the selected environment's addressing before claiming connectivity; an accepted focused runtime change may be necessary.
The service listener must also accept that private address family.
Do not silently change runtime defaults without target evidence and acceptance.

1. Approve feasible zero-charge target and topology; record entitlement and outbound connectivity evidence without credentials.
   Pin a reviewed commit and production image digests.
2. Prepare production web packaging and explicit backend target selection.
   Verify build with synthetic public configuration, no owner secrets and no provider calls.
   Coordinate heavy builds with the parent operator.
3. Establish private database/Redis persistence, domains, scoped runtime variables and provider/Clerk alignment.
   Do not auto-run this step from the current plan.
4. Run the explicit migrator once before API/worker activation.
   It serializes via advisory lock, has statement/lock timeouts, and checks exact migration history on readiness.
   [Railway pre-deploy commands](https://docs.railway.com/deployments/pre-deploy-command) can run with private network/environment access; volumes are not mounted there.
   Set a bounded release timeout and gate both dependent rollouts on success.
   Do not attach a duplicate independent migration command to every service or assume a pre-deploy hook coordinates multiple service releases.
5. Roll out API/worker, then realtime, then web.
   Use backend `/health/ready` for deployment admission and `/health/live` for liveness.
   Realtime readiness includes internal API; worker includes schema/queue/generation checks.
   Web needs an agreed lightweight production check; there is no equivalent backend health route in web to assume.
6. Verify SIGTERM/drain with platform grace greater than the configured shutdown deadline (local Compose uses 15 seconds versus 10 seconds).
   Check active voice, sockets, queue interruption and durable recovery.
   [Railway healthchecks](https://docs.railway.com/deployments/healthchecks) gate rollout but do not continuously monitor after activation.
   Do not claim zero downtime for persistent services; volume redeployment has its own availability constraints.
7. Execute separately authorized deployed acceptance: sign-in, text/voice, reload/reopen/resume, failed/foreign access, socket recovery, private transport, secret-safe logs/metrics and collector outage.
   Preserve source-pinned results.
   The cutover and production-observability owners supply their own acceptance evidence.
8. Record rollback to the previous compatible image/configuration.
   Do not reverse or delete PostgreSQL history as a rollback shortcut.
   Backup restore is a separate rehearsed operation; a persisted volume alone is not backup evidence.

## Work that can proceed now

This document, [release plan](../plans/release-deployment.md), the production `web` target in `Dockerfile` and the static packaging checks in `scripts/test/deployment-packaging.test.mjs` prepare the bounded packaging seam without modifying local Compose dev targets or backend runtime defaults.
No cloud account, provider key, Clerk secret, microphone, Convex access or inference is required for this preparation.

Actual deployment still needs owner-accessible target authorization, verified no-charge capacity for the accepted topology, approved domains and Clerk instance configuration, existing authorized provider credentials supplied through a secret store, and approved internal/metrics credentials if absent.
Do not ask for secrets in chat.
Access alone does not resolve the documented service/volume mismatch.
New infrastructure/secret creation remains gated.
The cutover owner owns fresh-data and retirement operations; no legacy data has been read or mutated here.

Validation performed on local `colima` (`29.5.2`) at this branch head:

- `node --test scripts/test/deployment-packaging.test.mjs` (static packaging tests pass) and `pnpm services:gate-lint` (0 warnings).
- `docker build --target services` built cleanly; `id` confirmed non-root `uid=1000(node)`.
- `docker build --target web` with synthetic public args (`NEXT_PUBLIC_API_URL=https://api.example.invalid` and synthetic base64 Clerk publishable key) built Next.js 16.4.5 production output cleanly (10/10 routes); `id` confirmed non-root `uid=1000(node)`, and `docker inspect` confirmed only `NODE_ENV=production`, `HOST`, `PORT`, `NEXT_TELEMETRY_DISABLED`, and public `NEXT_PUBLIC_*` vars (recorded on the 4-var build prior to adding optional empty `NEXT_PUBLIC_SENTRY_DSN` in `475c0af`, with zero server secrets and `SENTRY_DSN` excluded by `scripts/test/deployment-packaging.test.mjs`).
- Isolated container smoke test on `127.0.0.1:4399 -> PORT=3100` with synthetic runtime `CLERK_SECRET_KEY=sk_test_synthetic_placeholder` returned `HTTP/1.1 200 OK` on `/sign-in` with zero secret leakage in the rendered HTML; temporary container and `conversations-p3-verify-*` tags were removed afterward.
- No live login, provider call, cloud mutation, or production deployment test was run; `#26` and `#24` deployed criteria remain unverified.
