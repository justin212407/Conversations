# Local operations

This runbook describes the committed Slice 1 local runtime.
Its backend Compose startup, migrations, independent service restarts, `pg_dump` / isolated `pg_restore`, and compatible-revision rollback paths were rehearsed on 2026-12-10 using synthetic RS256 backend auth and `TEXT_PROVIDER=deterministic`; live owner-configured `--profile frontend` sign-in remains separately pending owner credentials.
Follow [development](development.md), [service regression](service-regression.md), [workspace](workspace.md), and [observability](observability.md) for their specific contracts.
[The local operations plan](../plans/release-local-ops.md) records verified and pending acceptance checks.
Cloud production deployment remains `#26`.

## Choose the intended entry point

| Entry point                                              | What runs                                                              | What it establishes                                                                    |
| -------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `docker compose … up -d postgres redis`                  | Persistent PostgreSQL and Redis only                                   | Infrastructure; no application or migrations                                           |
| `docker compose … up --build -d`                         | Dependencies, one-shot migration, API, worker and realtime             | Backend foundation; no frontend                                                        |
| `docker compose … --profile frontend up --build -d`      | Backend plus Next development server                                   | Complete local app entry point, requiring real owner Clerk configuration for sign-in   |
| `pnpm services:regression` / `pnpm workspace:regression` | Private verifier-owned stacks and synthetic signed identities/provider | Portable deterministic service/browser evidence; not owner Clerk sign-in or live voice |

The default Gemini worker has no usable provider without its server key.
Set `TEXT_PROVIDER=deterministic` for credential-free development readiness.
This development provider is distinct from the regression gate's privately mounted test fixture.
Leave the Google key empty to disable new voice admission.
Do not run live text/voice merely to establish infrastructure health.

## Prerequisites and ownership

Use Node 22 (matching Docker), pnpm 10.4.1 and Docker with Compose v2; the regression override specifically requires Compose >=2.24.4 for `!override`.
A fresh host checkout needs `pnpm install --frozen-lockfile` before host commands.
Registry/image/browser downloads require network; deterministic execution needs no external credentials.
Browser gates also require the pinned Playwright Chromium installation described in the regression guide.

Select a verified local Docker endpoint before mutations.
Inspect `docker context show` and the selected context endpoint; resolve inherited `DOCKER_HOST`, `DOCKER_CONTEXT` and TLS overrides rather than assuming the displayed context is the target.
Do not target a remote daemon.
The regression scripts enforce their own stronger target precondition; ordinary Compose commands do not inherit that protection.

Coordinate ports and project ownership before starting anything on a shared host.
Base Compose uses project `conversations-slice1`, shared image tags `conversations-slice1-{api,worker,realtime}`, and fixed default ports.
A different worktree is not automatically isolated.
Use a unique project and free ports; concurrent builds still share those image tags and must be serialized or supplied reviewed private image overrides.
Never stop another project's containers or prune shared images/networks/volumes.

Create a private env file outside the repository/build context from the tracked `.env.example`, with `umask 077`.
Do not copy an existing root `.env`.
Fill it privately; never print rendered Compose configuration, secret values or raw diagnostic captures.
Keep a durable private record of the project name, ports, revision and configuration location.
Example shell variables below contain paths/names only:

```sh
export LOCAL_PROJECT=conversations-local-owned
export LOCAL_ENV=/absolute/private/path/local.env
```

Use the same explicit project, Compose file and env file for every command:

```sh
docker compose --env-file "$LOCAL_ENV" -p "$LOCAL_PROJECT" -f docker-compose.yml up -d postgres redis
```

Compose's explicit `--env-file` avoids implicit root `.env` loading, but exported shell values take precedence.
Run from a controlled shell with conflicting application/Compose variables cleared.
The regression allowlist/isolation is implemented by its scripts; these manual examples are not that verifier.

## Configure and start

Defaults publish loopback PostgreSQL 55432, Redis 56379, API 4300, realtime 4301, worker health 4302 and opt-in web 4303.
Set `CONVERSATIONS_*_PORT` overrides before startup.
Compose uses internal PostgreSQL/Redis addresses regardless of host `DATABASE_URL`/`REDIS_URL`; host processes must use loopback mapped ports instead.

Generate a fresh server-only `REALTIME_INTERNAL_SECRET` from at least 32 random bytes; API and realtime must agree.
Clerk requires the same instance's publishable key, secret or verification key, exact HTTPS issuer and explicit frontend origin allowlist in `CLERK_AUTHORIZED_PARTIES`.
Complete frontend sign-in needs real owner configuration; blank credentials provide only unauthenticated foundation behavior.
A browser-facing URL must be reachable from the browser, never `http://api:4300` or another Compose hostname.
Compose constructs local API/realtime/voice URLs from published ports and assumes browser host `localhost`.
Use that host consistently; if using 127.0.0.1 or a custom frontend port, include its exact origin in the allowlist.
`NEXT_PUBLIC_API_URL` is an origin without a `/v1` suffix.
Provider and internal secrets are never `NEXT_PUBLIC_*` values.

```sh
docker compose --env-file "$LOCAL_ENV" -p "$LOCAL_PROJECT" -f docker-compose.yml --profile frontend up --build -d
docker compose --env-file "$LOCAL_ENV" -p "$LOCAL_PROJECT" -f docker-compose.yml ps -a
```

Inspect the migration exit status and service health.
With default ports, GET `/health/ready` on loopback 4300, 4301 and 4302; substitute your mapped ports.
Readiness means dependency/schema/provider configuration readiness, not signed-in product acceptance, actual provider quota, collector ingestion or correct browser origin.
Check the frontend separately at its selected port.
The frontend image runs Next development, not a production web build.

## Independent host processes

Build once from the repository root after frozen installation:

```sh
pnpm services:build
```

Start only owned Compose PostgreSQL/Redis.
A private host env file needs `DATABASE_URL`/`REDIS_URL` pointing to their loopback mapped ports, `HOST=127.0.0.1`, the appropriate browser/public URLs, matching queue/realtime prefixes and Clerk configuration.
Do not use container hostnames.
`CONVERSATIONS_*_PORT` changes Compose mappings only; backend processes use `PORT` (defaults API 4300, realtime 4301, worker 4302).
Worker queue producers/consumers must retain a consistent `TEXT_QUEUE_PREFIX`; use distinct prefixes for independently owned stacks.
No containerized app may occupy those same host ports.

The convenience `services:dev`, package `dev` and `services:migrate` scripts automatically load root `.env`.
To keep this runbook's private-file boundary, use compiled entrypoints from the repository root in separate terminals instead; set a distinct `PORT` per terminal when overriding defaults:

```sh
node --env-file="$LOCAL_ENV" packages/database/dist/migrate-cli.js
node --env-file="$LOCAL_ENV" apps/api/dist/index.js
node --env-file="$LOCAL_ENV" apps/worker/dist/index.js
node --env-file="$LOCAL_ENV" apps/realtime/dist/index.js
```

Each line is an independent invocation, not a sequence in one terminal.
Process environment overrides Node env-file values.
Rebuild services after source/shared-package changes.
For host frontend, run the actual Next entrypoint with the private configuration loaded and app directory selected:

```sh
node --env-file="$LOCAL_ENV" apps/web/node_modules/next/dist/bin/next dev apps/web --port 4303
```

Use the selected free web port and matching allowlists.
Next also reads app-local env files; use a clean checkout without owner app-local files and keep configuration ownership explicit.
This host frontend command remains unexecuted in this audit.

## Explicit migrations and restart

Compose initial startup waits for healthy PostgreSQL, then successful `migrate`, before API/worker start.
Realtime depends on Redis; it may start before API is ready.
Explicitly apply committed migrations before new application revisions:

```sh
docker compose --env-file "$LOCAL_ENV" -p "$LOCAL_PROJECT" -f docker-compose.yml run --rm migrate
```

Do not generate replacement migrations or edit applied SQL during operations.
The runner serializes through a PostgreSQL advisory lock, with bounded lock/statement timeouts.
API/worker readiness verifies expected migration hashes and required tables, including voice migration 0004; a missing/changed history is a repair investigation, not permission to alter the migration ledger.

Restart one owned process independently after quiescing active work when practical:

```sh
docker compose --env-file "$LOCAL_ENV" -p "$LOCAL_PROJECT" -f docker-compose.yml restart worker
```

Use `api`, `realtime` or `web` for the intended service (web requires the frontend profile).
`restart` does not rebuild images, apply changed environment or run migrations.
Use `up -d --build <service>` with the same options to recreate after reviewed source/configuration changes; dependencies may also be considered by Compose, so inspect the planned scope.
Service SIGTERM handling has a configured deadline; interruption can leave a durable failed/interrupted operation rather than complete an answer.
Redis/realtime interruption invalidates socket continuity: clients need fresh tickets and authoritative history reconciliation.
Never replay a completed operation by manually reinserting jobs or deleting Redis keys.

## Backup and isolated restore rehearsal

A named volume surviving `down` is persistence, not a backup.
Before upgrades, stop owned web/API/worker/realtime to prevent new commands and wait for their bounded shutdown.
Keep PostgreSQL/Redis running.
Record the source revision and migration version separately without exporting secrets/transcripts into reports.
Create a private PostgreSQL custom-format dump:

```sh
umask 077
docker compose --env-file "$LOCAL_ENV" -p "$LOCAL_PROJECT" -f docker-compose.yml exec -T postgres pg_dump -U conversations -d conversations -Fc > "$LOCAL_BACKUP"
```

Set `LOCAL_BACKUP` beforehand to a new file in private storage outside Git/build context.
Confirm command success and nonempty output; a file alone does not prove recoverability.
Dumps contain complete private conversation data: restrict access and follow the owner's retention policy.
Default local credentials/database names above are fixed by base Compose; adapt only to reviewed configuration changes.

Restore only into a separate newly named project with fresh volumes/free ports and its own env/configuration.
Start its PostgreSQL/Redis only, then restore into its empty database:

```sh
docker compose --env-file "$RESTORE_ENV" -p "$RESTORE_PROJECT" -f docker-compose.yml exec -T postgres pg_restore -U conversations -d conversations --no-owner --no-privileges --exit-on-error < "$LOCAL_BACKUP"
```

Do not use `--clean` against an existing database.
Apply the chosen revision's explicit migrations and start its services only after successful restore.
Check readiness, migration history, owned conversation/message/operation identities and reload/reconnect behavior with the intended owner.
A database dump does not capture Redis BullMQ jobs, credentials or an active provider connection.
Durable PostgreSQL handoffs support recovery, but active-turn/queue recovery must be rehearsed; do not claim a dump alone preserves in-flight provider execution.
Preserve the original environment until validation succeeds.

## Rollback and failure recovery

There is no down-migration command in this repository.
Prefer fixing forward with a reviewed new migration.
An application rollback may coexist with additive ahead migrations because readiness checks require its own expected hashes, but this is not proof of semantic compatibility.
Check compatibility before deploying an earlier revision; do not blindly switch images against a changed schema.

For an incompatible migration or damaged database, stop writers, retain the failed environment for investigation and restore the pre-change dump into a separate project at its matching revision.
Validate there before any owner-approved cutover; post-backup writes are outside that recovery point.
Retain original configuration privately because public URLs, Clerk instance, queue prefixes and internal secrets must agree.
Do not reuse old Redis volumes blindly with restored database state.
No automatic production restore/cutover is provided here.

For readiness failures, distinguish dependency connectivity, pending/mismatched migrations and unavailable provider configuration.
Use bounded secret-safe service logs and [observability](observability.md) request/operation correlation; do not publish raw logs or rendered environments.
Never repair by truncating conversation tables, deleting migration rows, flushing shared Redis or touching old Convex data.

## Stop and retain data

```sh
docker compose --env-file "$LOCAL_ENV" -p "$LOCAL_PROJECT" -f docker-compose.yml --profile frontend down
```

This stops/removes this project's containers/network and retains named volumes.
`down --volumes` destroys its PostgreSQL/Redis data; use it only after explicit owner choice and verified backup where needed.
Do not perform global prune.
Retain owner state and record the owned resources after a rehearsal.
Clean up only fixtures explicitly designated disposable; preserve other resources.

## Recorded local rehearsal

Executed on 2026-12-10 against merged `main` (`1e1bb08c86fc1659a3a71493d0b2ba43ac476152`) on local `colima` (`29.5.2`) using disposable unique projects, free loopback ports, private `0600` env/override files outside Git, `TEXT_PROVIDER=deterministic`, empty `GOOGLE_GENERATIVE_AI_API_KEY`, and a synthetic RS256 `CLERK_JWT_KEY` (no owner secrets, no live Clerk login, no live Gemini calls, no Convex operations):

- **Fresh unique-project Compose setup and idempotent migration** (`conversations-local-ops-rehearsal-a`, ports `55451`/`56451`/`4351-4353`): `docker compose ... up --build -d` ran `migrate` to exit `0` with all 5 migrations (`0000`-`0004`) applied, `GET /health/ready` returned `200` on API, worker, and realtime, and a repeat `docker compose ... run --rm migrate` exited `0` idempotently.
- **Empty history, first write, and independent service restarts**: `GET /v1/conversations` confirmed `0` initial conversations; creating a conversation and posting Turn 1 completed 2 durable messages (`user` + deterministic `assistant`); restarting `worker`, `api`, and `realtime` independently returned `/health/ready` `200`, preserved exact Turn 1 message IDs, and completed post-restart Turn 2 (4 messages, 2 completed operations).
- **Backup and isolated fresh-project restore** (`conversations-local-ops-rehearsal-b`, ports `55461`/`56461`/`4361-4363`): after stopping Project A writers cleanly, `pg_dump -U conversations -d conversations -Fc` produced a `36K` `0600` dump; restoring into empty Project B via `pg_restore --no-owner --no-privileges --exit-on-error` followed by explicit `migrate` and service startup returned `/health/ready` `200`, matched all 1 conversation, 4 message IDs, 2 operation IDs, and 5 migration rows identically to Project A, and completed post-restore Turn 3 (6 completed messages total).
- **Compatible-revision rollback**: building the previous compatible revision (`39757767249e574fd7ba4ca3e25afaec3f209126`) into a separate temporary tag and starting its `migrate`, `api`, `worker`, and `realtime` against Project B's live 6-message PostgreSQL returned `/health/ready` `200` and read back all 6 completed messages intact without modifying or reversing PostgreSQL data.
- **Scoped cleanup**: removed only the two disposable rehearsal projects, their volumes/networks, temporary rehearsal images, and private rehearsal directory; all pre-existing owner/acceptance containers, volumes, and Convex data remained untouched.

## Evidence still required

The rehearsal above verifies fresh Compose backend setup, idempotent migrations, independent service restarts, `pg_dump` / isolated `pg_restore`, and compatible-revision rollback using synthetic RS256 backend authentication and `TEXT_PROVIDER=deterministic`.
The [owner-configured frontend rehearsal](owner-compose-verification.md) now records real Clerk `--profile frontend` browser sign-in, initially empty history, UI text completion, reload/list/reopen and durable continuation after independent worker/API/realtime/frontend restarts on source `98e232e109725c24f66472d855442515ed725200`.
It uses fresh isolated volumes, deterministic text and no live Gemini calls. The separate host-only frontend command remains unexecuted; it is an alternative to the verified Compose frontend path.
Existing synthetic Linux gates remain separate regression evidence.
Deployed TLS/WSS, platform secret storage, collector networking, and cloud recovery remain production `#26` checks, not passes supplied by this document.
