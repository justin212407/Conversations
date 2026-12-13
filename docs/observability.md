# Service diagnostics and failure investigation

API, worker and realtime use the same server-only diagnostics boundary. JSON Pino logs retain fixed event names and safe IDs, OpenTelemetry carries causal context through HTTP/admission, durable job publication, worker/provider execution, finalization, event relay and socket delivery, and each process owns an isolated Prometheus registry. Durable history/retry/fencing remain authoritative when collectors are down. No prompt, title, response, provider exception, credential, URL/query, baggage or tracestate is captured by default.

The local foundation covers merged text, Gemini voice and realtime services, with optional bounded frontend error summaries described below. Historical Vapi #23 is superseded by Gemini #40. Actual deployed HTTPS/WSS/diagnostics evidence remains #26. The owner temporarily waived hosted CI; reviewed local tests remain required.

## Enable local collectors

Ordinary services need neither collector nor metrics credential. Trace export stays disabled while `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` is empty; `/metrics` returns 404 while `METRICS_BEARER_TOKEN` is empty. Metrics registries and logs remain local and bounded. Never reuse the Clerk, provider or internal realtime credential for scrapes.

1. Generate at least 32 random bytes encoded as base64url and place the distinct result in the ignored root `.env` as `METRICS_BEARER_TOKEN`. Do not paste it into commands, issue comments or diagnostics. Set `OBSERVABILITY_UID`/`OBSERVABILITY_GID` to the current user's numeric IDs (for example, obtain those with `id -u`/`id -g`).
2. Run `pnpm observability:prepare`. It writes only `.local-observability/prometheus.yml`, with directory 0700/file 0600. That ignored directory is excluded from Docker build context. The script prints no credential. Prometheus runs with the matching UID/GID so the private bind mount remains readable without widening its mode.
3. Use the opt-in overlay/profile:

   ```sh
   docker compose -f docker-compose.yml -f docker-compose.observability.yml --profile observability up --build -d
   ```

   Inspect the intended project and review a Docker mutation plan before running this in a shared environment. Services have no collector dependency and continue without it. The overlay explicitly permits HTTP on its local private Docker bridge; production flags default false.

4. Open Jaeger at `http://localhost:16687` and Prometheus at `http://localhost:19090`. OTLP HTTP accepts host-process traces at `http://127.0.0.1:14318/v1/traces`; container services use `http://jaeger:4318/v1/traces`. Ports are loopback-only and configurable. The pinned Jaeger 2.22 configuration caps in-memory traces at 2000 with a memory limiter; Prometheus 3.13.5 LTS uses bounded memory/queries and ephemeral 192 MiB storage with 6 h/128 MB block retention and 16 MB WAL segments. Smaller WAL segments leave room for its retained write-ahead logs; block retention alone does not cap WAL/checkpoint/head storage. Restart clears local collector history.
5. Stop only collectors with the same project/files/profile and `stop jaeger prometheus`. Leave service/PG/Redis volumes intact. Disabling the overlay and clearing export/token environment settings removes diagnostics exposure; no data migration is involved.

The collector receives only safe spans; Prometheus receives only the scrape token. Neither receives Clerk, model, internal realtime, database or Redis credentials. Treat collector UIs as local operational data; their loopback binding is not production authentication. Do not print `docker compose config` with real interpolated secrets; use validation-only output or synthetic configuration when reviewing it.

## Follow one operation

Use the 202 response's `operationId` and `conversationId`, or a safe error response's server-generated `requestId`. Search JSON service logs for these exact fields. `command.admit.finished` records admitted operation/message IDs. Follow `job.publish.finished`, `job.execute.finished`, `provider.generate.finished`, `operation.finalize.finished`, `event.publish.finished` and `event.deliver.finished`; each includes the applicable IDs plus trace/span IDs. A publication attempt and a domain operation are different identities: repeated delivery can create another span while remaining one operation/provider execution. Logs never contain the response text.

In Jaeger select `conversations-api`/`conversations-worker`/`conversations-realtime` or search the trace ID from those logs. The producer/consumer parent edges continue across durable boundaries, even after HTTP has finished. Provider failure marks the provider/job spans with a safe failure code; finalization can succeed while persisting a failed response. Event delivery means the server's WebSocket send completed, not that a browser rendered/acknowledged it. Public frames retain their existing application shape and only request ID correlation; traceparent/tracestate remain internal.

For scripted checks against the pinned Jaeger version, use `GET /api/v3/services` and `GET /api/v3/traces/<traceId>` on its query port. Trace responses wrap OTLP data in `result.resourceSpans`; enumerate their `scopeSpans[].spans` and resource service names. The [official query API](https://github.com/jaegertracing/jaeger-idl/blob/main/proto/api_v3/query_service.proto) describes this format.

Sampling defaults to 0.1, applies equally to remote/local trace IDs and ignores the incoming sampled bit. Set `TRACE_SAMPLE_RATIO=1` explicitly for a short local investigation; an absent trace can mean sampling, bounded queue loss or collector outage. Incoming baggage/tracestate are discarded. No global HTTP/SDK auto-instrumentation can accidentally record provider URLs or headers. Export batches are capped at 256 queued spans/64 per export, concurrency 1 and a 750 ms exporter timeout; shutdown allows at most the lesser of 1 s or a quarter of the service shutdown budget. Export failure does not fail admission, repeat generation or become a readiness dependency.

## Investigate a Gemini voice activity

Use the owned conversation and voice operation ID to find `voice.admit.finished`, then the audio-ticket HTTP request's server-generated `requestId`. The voice session ID intentionally equals its operation ID; neither is a Clerk session identity. Admission and audio-ticket requests can start separate traces. The audio-ticket trace follows validated private grant redemption into `voice.activity`, with the same operation ID and applicable message IDs. Existing grants without diagnostic context still work; malformed optional context is discarded, and context never grants access. Tickets, authorization and provider handles must never be used as search terms or copied into diagnostic reports.

`provider.generate` covers one Live response, including setup and joined cancellation. `voice.transcribe` records the authoritative ASR attempt and user-message mutation; `voice.finalize` records the response seal, and `voice.playback` records the exact playback acknowledgement that can complete the assistant message. `voice.end` covers resource joining and durable session settlement. A new settlement recovery starts a new trace with stable operation/conversation identities, rather than claiming an earlier HTTP request is still executing. Completed user messages survive later interruption; diagnostics do not finalize a message or repeat provider work.

For each message event, the stored outbox carrier identifies the span performing its durable mutation. `event.publish` continues that carrier, while the outgoing private Redis event carries the publication span's context. The real gateway's `event.deliver` is a child of that publication attempt. Match the same event UUID and message UUID through these three boundaries; a trace ID alone does not prove the parent edges. Public socket frames retain only request-ID correlation. Session/operation events carry their applicable operation identity, and message events carry their applicable message identity; no lookup in realtime or new public message-operation field is introduced.

Known provider/ASR quota or availability failures use `provider_unavailable`; other safe provider categories retain their existing names. A canceled pending ASR `AbortError` is `interrupted`. Unknown storage/control failures remain `dependency_unavailable`, and domain conflicts remain `conflict`; a failed persistence stage does not imply a Google outage. `voice.activity`, `voice.transcribe`, `voice.playback` and `voice.end` use the same fixed operation counters and duration histogram, without per-frame logs or identity labels.

After building services, run `node --test apps/api/test/voice-events.test.mjs` with `TEST_DATABASE_URL` and `TEST_REDIS_URL` set to isolated task fixtures. It uses real signed API authentication, an actual HTTP audio-ticket request, voice/realtime WebSockets, PostgreSQL and Redis, plus a synthetic provider and in-memory OpenTelemetry exporter. Success, transcription failure and pending interruption assert exact mutation/publication/delivery parent IDs, canonical event/message identities and zero connection gauges. Separate scenarios compare persisted messages/outbox and exactly one Live/ASR execution under enabled tracing, sampling disabled and throwing stream/exporter sinks, including preservation of an already completed user. Canary scans cover serialized logs, span attributes and metric text. These checks do not establish collector ingestion for voice, live-provider hearing, browser rendering or deployed security; the existing collector gates and #26 remain separate evidence.

## Read bounded metrics

Scrapes require `Authorization: Bearer <separate metrics credential>`; no cookie or Clerk session grants access. The API advertises `/metrics` in runtime OpenAPI only while configured. Scrapes are excluded from their own metrics/log stream. Registry labels never contain resource IDs, URLs, error strings, model names or dynamic queue prefixes; unknown routes/methods map to fixed categories.

Useful PromQL examples:

```promql
sum by (service, status_class) (rate(conversations_http_requests_total[5m]))
histogram_quantile(0.95, sum by (le, service) (rate(conversations_http_request_duration_seconds_bucket[5m])))
sum by (service, stage, failure_code) (increase(conversations_operations_total{outcome="failed"}[15m]))
conversations_active_connections
sum by (failure_code) (increase(conversations_operations_total{stage="socket.close"}[15m]))
```

Stages include command admission, job publication/execution, provider generation, voice activity/transcription/playback/settlement, finalization, event publication/delivery, socket connect/subscribe/close and runtime recovery. Safe failures distinguish provider unavailability/errors, timeout/context/output limits, interruption/expiry, auth/access, Redis interruption, heartbeat, protocol/buffer limits, shutdown and generic dependency failure. Startup/shutdown/dependency-transition events use fixed names. Socket reconnect activity is inferred from repeated admitted subscriptions and closure/recovery causes; the server cannot identify a browser's reconnect attempt without accepting additional browser identity.

## Reproduce a failure without live credentials

Build services, then run:

```sh
pnpm services:build
node --test apps/worker/test/observability.test.mjs
```

The test creates its own temporary PostgreSQL database, queue prefix, Redis keys and free HTTP/socket/OTLP ports. Actual Clerk SDK signature verification gates HTTP; a synthetic provider streams a partial result then fails. Assertions check durable failure, exactly one provider call after replay, all causal span stages/parents, protected metrics, socket cleanup, public schema compatibility and absence of secret/title/transcript canaries in logs, real OTLP export and metric text. Its local receiver is a deterministic protocol capture, not a claim that Jaeger was running.

For an actual collector ingestion check, first start only your owned local collector profile, then set `TEST_OTLP_FORWARD_URL=http://127.0.0.1:14318/v1/traces` for that same test. Its receiver forwards safe captured packets; inspect trace `13579bdf13579bdf13579bdf13579bdf` in Jaeger. Forwarding is best effort; verify collector state independently before claiming success. Keep production evidence separate. The test drops only its own unique database/queue/keys and never reads root secrets or old Convex.

If a command is pending, inspect request/job publication then queue readiness. If provider execution failed, inspect its safe code and the durable assistant/operation status; controlled retry retains the original input. If finalization failed, lease recovery interrupts stale work instead of paying again. If a socket closed for Redis/auth/heartbeat/buffer failure, clients must obtain a fresh ticket and reconcile history; metrics cannot replace that checkpoint. Never recover by deleting shared Redis/PG data or reenqueuing a completed operation.

## Production boundary

Production requires explicit HTTPS frontend origins and WSS public socket URLs. Internal realtime API HTTP and collector HTTP are rejected unless their distinct private-network flags are explicitly true. These flags are trust declarations for an operator-controlled private network, not hostname detection or public TLS substitutes. The local overlay declares its private Docker bridge only; production templates must make their own decision. Configure TLS at the public ingress/platform and restrict health/metrics/internal routes through the deployment network. Services do not trust arbitrary forwarded headers by default. Actual certificate, proxy, ownership/CORS and deployed diagnostic checks remain #26.

Keep all secret-bearing env/scrape files ignored and outside images. The service telemetry package is server-only; shared application contracts import no SDK. Optional frontend diagnostics follow the separate error-only boundary below. Dependency scanning remains #25 and rate limiting remains Slice 2.

### Separate operational listeners

API and realtime accept optional server-only `PUBLIC_PORT`. When absent, the
existing `HOST`/`PORT` listener and local Compose probes remain unchanged. When
present, `HOST`/`PUBLIC_PORT` serves product REST/OpenAPI and the existing voice or
history WebSocket; `HOST`/`PORT` serves health, protected metrics and API internal
realtime authorization. Both ports must be valid and distinct. Empty/invalid
values, equal ports and any worker `PUBLIC_PORT` fail startup safely. The worker
keeps its one operational listener. This adds a socket inside each existing
process, sharing its readiness, metrics, telemetry, resources and shutdown owner.

Keep the operational port off public domains and TCP proxies. Public operational
requests and operational product requests return safe 404 responses; operational
WebSocket upgrades are rejected. Internal/metrics credentials remain mandatory.
Public OpenAPI omits every private health, metrics and internal path in this mode.
Listener separation creates no firewall, TLS certificate or trusted network.

On Railway, set service `PORT` to the operations port, configure
`deploy.healthcheckPath` as `/health/ready` and set the public domain's explicit
target port to the chosen `PUBLIC_PORT`. For example, API `PORT=4300`,
`PUBLIC_PORT=4310`; realtime `PORT=4301`, `PUBLIC_PORT=4311`; worker `PORT=4302`
without a public domain. The application must bind an address reachable by the
platform checker/private mesh; a loopback-only listener cannot be assumed to work.
`REALTIME_API_URL` must address the API's operational port, such as
`https://<private-api-host>:4300`, or `http://api.railway.internal:4300` only after
explicitly justifying `REALTIME_ALLOW_PRIVATE_HTTP=true`. Collector policy remains
separate. Railway documents healthchecks on `PORT`, not a separate
`RAILWAY_HEALTHCHECK_PORT`; timeout uses `deploy.healthcheckTimeout` or
`RAILWAY_HEALTHCHECK_TIMEOUT_SEC`. [Healthchecks](https://docs.railway.com/deployments/healthchecks),
[domain target ports](https://docs.railway.com/networking/domains/working-with-domains#target-ports).

Run `pnpm workspace:regression --split-listeners` for the same service-backed
browser flows with synthetic signed identity/providers and real isolated services.
Its unique local Compose override maps product and operations ports separately,
keeps internal authorization/scrapes/probes on operations ports, and checks public
404/OpenAPI boundaries before exercising the browser. Default verification mode
retains its existing behavior. Both remain local evidence: actual domain targets,
private reachability, TLS, platform probes, private collectors and ticket/header
privacy in platform edge logs require separate deployed acceptance under #24/#26.

### Optional authenticated outbound diagnostics

Services support optional explicit server-only OTLP authentication and outbound closed metrics export without exposing private `/metrics` or adding a fourth backend service.
Outbound metrics export defaults off while `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` is empty.
When configured, `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` enforces the same raw authority URL and production HTTPS rules as `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, and `OTEL_EXPORTER_OTLP_METRICS_INTERVAL_SECONDS` defaults to `30` within `1-300` seconds.
Explicit `OBSERVABILITY_OTLP_AUTHORIZATION` (or signal-specific `OBSERVABILITY_OTLP_TRACES_AUTHORIZATION` and `OBSERVABILITY_OTLP_METRICS_AUTHORIZATION`) accepts only bounded printable ASCII `Basic` or `Bearer` values up to 2048 characters, requires a configured target endpoint, and enforces matching endpoint origins whenever one credential is shared across signals.
Ambient `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_EXPORTER_OTLP_TRACES_HEADERS`, and `OTEL_EXPORTER_OTLP_METRICS_HEADERS` are never inherited or sent.
Parent-owned HTTP/HTTPS requests never follow 3xx redirects, discard receiver response bodies immediately, preserve signal-specific `OTEL_EXPORTER_OTLP_TRACES_*` and `OTEL_EXPORTER_OTLP_METRICS_*` TLS files over generic `OTEL_EXPORTER_OTLP_*` files, and share one bounded `DiagnosticLookup` owner whose child environment never receives diagnostic credentials.

Outbound OTLP metrics project only the five owned application families directly from the service's own Prometheus instruments (`conversations_operations_total`, `conversations_operation_duration_seconds`, `conversations_http_requests_total`, `conversations_http_request_duration_seconds`, and `conversations_active_connections`) using closed allowlisted labels, cumulative temporality, exact per-bucket histogram counts in seconds, and process start/reset identity.
Arbitrary registry additions cannot escape, private `/metrics` behavior is unchanged, and each snapshot is bounded to 256 KiB, 2000 data points, at most one in-flight export, and at most one replaceable pending snapshot.
Collector authentication, quota, redirect, network, or DNS failures degrade diagnostics only and never alter readiness, durable writes, or provider execution.
Startup failures after diagnostics construction clean up owned timers and transports promptly.
Local synthetic receiver verification does not establish cloud OTLP entitlements, hosted PromQL translation, retention, or deployed ingestion; those remain separate `#24`/`#26` acceptance receipts.

### Local transport configuration validation

`REALTIME_PUBLIC_URL`, `REALTIME_API_URL` and `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` are checked as raw authority URLs before any parser can repair them. Whitespace/control characters, backslashes, missing authority separators, empty hosts/ports and any `@`, `?` or `#` delimiter are rejected, including empty userinfo/query/fragment. Do not trim a copied value to conceal a configuration error. Correct the local/server configuration without printing its contents. Invalid realtime transport configuration reports a fixed category; collector configuration reports only its field name.

The shared server-only parser validates syntax, while the existing caller policies still require WSS and `/v1/connect` for public production realtime, HTTPS and the root path for the internal API, and HTTPS with a permitted trace path for collectors. Distinct private-network flags allow only their corresponding internal HTTP boundary; they never permit malformed URLs or public WS. Valid numeric ports, IPv6 authorities and uppercase schemes remain usable. Empty/absent collector configuration continues to disable export. Database and Redis URLs retain their separate credential-bearing policies.

The config regressions exercise the actual two service configuration loaders with synthetic values and no network or environment-file access:

```sh
pnpm --filter @conversations/service-runtime exec tsx --test test/transport-config.test.ts
```

The original 52-case regression ran before the fix: 38 cases failed because an exception was missing and 14 passed. Parsed URL field checks alone missed the malformed input; the realtime schema's earlier URL validation also normalized some values before a later syntax guard could inspect them. Keeping transport fields as raw strings until the shared parser fixed that second layer. The expanded 62-case suite now also checks invalid hosts/relative URLs and the existing empty-collector behavior. This validates local configuration rejection and safe errors, not a deployed certificate, proxy, trusted network or production secret store. Local Gemini diagnostics verification is described above; full #24 acceptance still requires actual deployed operational evidence under #26.

Verified locally on macOS with Node 22.23.1 and pnpm 10.4.1: all 62 transport regressions and all 104 service-runtime tests pass, including the amended compatibility case that retains database/Redis normalization while rejecting malformed transport values. Shared/runtime builds, runtime type/lint checks and dependent API/realtime builds/typechecks pass using isolated worktree dependencies and outputs. The frozen offline installation first reported a missing registry tarball; a normal frozen installation completed without a lockfile/resolution change. No hosted, Linux-container, real-provider or deployed pass is claimed by this bounded check.

## Production security and observability acceptance

This runbook defines the operator checklists and receipt templates required to close the remaining production security and deployed observability criteria for `#24` alongside `#26` deployment.
Local diagnostics tests and source audits establish code readiness only, not deployed acceptance.
Deployment execution under `#26` supplies the deployed candidate required for `#24` verification, so `#26` rollout must not wait on `#24` closure.
Instead, `#24` closure consumes the reviewed receipts recorded against that `#26` candidate before final `#26` and `#15` release sign-off.
Leave every checkbox below unchecked until the corresponding check passes on the actual deployed candidate, and never record raw secret values, tokens, cookies, tickets, or user content in receipts.
See [production-observability-readiness.md](./production-observability-readiness.md) for the source-pinned gap audit and [observability.md](../specs/behaviors/observability.md) for normative behavior contracts.

### Candidate metadata and prerequisite inputs

Record these inputs before starting deployed validation so every receipt is tied to one immutable release candidate.

| Field                                       | Recorded value                                                                                       |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Pinned commit SHA                           | `<git-commit-sha>`                                                                                   |
| Frontend production artifact / image digest | `<digest-or-build-id (Next.js production build, not dev mode)>`                                      |
| API / worker / realtime image digests       | `<api-digest> / <worker-digest> / <realtime-digest>`                                                 |
| Hosting platform, region, and topology      | `<platform, region, ingress/proxy layer, private network>`                                           |
| `$0` capacity authorization                 | `<confirmed zero-charge plan; no paid fallback or new billable resources>`                           |
| Public domains                              | `Web: https://<web-host>; API/Voice: https://<api-host>; Realtime: wss://<realtime-host>/v1/connect` |
| Optional external diagnostics destination   | `Disabled (default) or <existing authorized $0 destination>`                                         |
| Authorized acceptance operator and UTC date | `<operator> / <YYYY-MM-DDTHH:MM:SSZ>`                                                                |

- [ ] Candidate uses production build artifacts for web, API, worker, and realtime rather than local Compose development targets.
- [ ] Strict `$0` capacity is confirmed before rollout, and optional external error diagnostics remain disabled unless an existing authorized `$0` destination is documented.
- [ ] Pre-rollout database migration command, durable volume ownership, rollback compatibility, and backup/restore procedure are documented for this candidate.

### Endpoint and reachability matrix

Document every public and private surface for the candidate before rollout.
Both `REALTIME_ALLOW_PRIVATE_HTTP` and `OBSERVABILITY_ALLOW_PRIVATE_HTTP` default to `false`.
Setting either flag to `true` declares operator trust in an isolated private network; it does not create network isolation, relax URL syntax checks, or allow public `ws://` or non-HTTPS frontend origins.
Database (`DATABASE_URL`) and Redis (`REDIS_URL`) URLs do not universally enforce TLS in service configuration, so record actual TLS or private-network isolation for both, especially because Redis stores ephemeral realtime and voice grants containing bearer authorization.

| Surface                      | Path / port                                                                 | Exposure boundary                                         | Transport encryption                                   | Allowed callers / auth boundary                   | Private HTTP flag exception                                          |
| ---------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------- | -------------------------------------------------------------------- |
| Web frontend                 | `https://<web-host>`                                                        | Public HTTPS                                              | Public TLS at ingress                                  | Browsers; Clerk session                           | None (`NEXT_PUBLIC_API_URL` requires HTTPS)                          |
| API REST                     | `https://<api-host>/v1/*`, `/openapi.json`                                  | Public HTTPS                                              | Public TLS at ingress                                  | Allowed browser origins; Clerk Bearer JWT         | None                                                                 |
| API Voice WebSocket          | `wss://<api-host>/v1/voice/audio`                                           | Public WSS                                                | Public TLS at ingress                                  | Allowed browser `Origin`; one-use ticket          | None (`VOICE_PUBLIC_URL` requires `wss:`)                            |
| Realtime WebSocket           | `wss://<realtime-host>/v1/connect`                                          | Public WSS                                                | Public TLS at ingress                                  | Allowed browser `Origin`; one-use ticket          | None (`REALTIME_PUBLIC_URL` requires `wss:`)                         |
| API internal realtime routes | `POST /internal/realtime/redeem`, `/check`, `/release` (`REALTIME_API_URL`) | Private network only                                      | `<HTTPS or private mesh/VPC>`                          | Realtime service only; `REALTIME_INTERNAL_SECRET` | `REALTIME_ALLOW_PRIVATE_HTTP=<false or true; justify boundary>`      |
| Service health routes        | `GET /health/live`, `/health/ready` (API, worker, realtime)                 | Private / platform probes only                            | `<HTTPS or private network>`                           | Platform health checker only                      | N/A                                                                  |
| PostgreSQL                   | `DATABASE_URL` (+ optional `DATABASE_CA_CERT`)                              | Private network OR authenticated public managed-TLS (#64) | `<verify-full TLS (CA + hostname) or private network>` | API, worker, migration job (not realtime)         | N/A                                                                  |
| Redis / Valkey               | `REDIS_URL`                                                                 | Private network OR authenticated public managed-TLS (#64) | `<rediss: strict TLS or private network>`              | API, worker, realtime; auth required              | N/A                                                                  |
| Service metrics              | `GET /metrics` (API, worker, realtime)                                      | Private network only                                      | `<HTTPS or private network>`                           | Scraper only; `METRICS_BEARER_TOKEN`              | N/A                                                                  |
| Trace collector and UIs      | `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, Jaeger/Prometheus UI                  | Private / operator-only                                   | `<HTTPS or private network>`                           | Services (ingest); operators (UI auth)            | `OBSERVABILITY_ALLOW_PRIVATE_HTTP=<false or true; justify boundary>` |

- [ ] Public exposure is limited to Web HTTPS, API HTTPS + `/v1/voice/audio` WSS, and Realtime `/v1/connect` WSS.
- [ ] API internal routes (`/internal/realtime/*`), service health routes (`/health/live` and `/health/ready` for API, worker, and realtime), `/metrics`, and collector endpoints are unreachable from the public internet (with health probes restricted to platform/private callers); PostgreSQL and Redis/Valkey use either private networking or the reviewed authenticated public managed-TLS profile below.
- [ ] Any `REALTIME_ALLOW_PRIVATE_HTTP=true` or `OBSERVABILITY_ALLOW_PRIVATE_HTTP=true` setting is explicitly recorded above with the concrete private-network boundary that justifies it.

#### Authenticated public managed-TLS datastore profile (`#64`)

Card-free `$0` managed datastore tiers (such as Aiven Free PostgreSQL 18.7 `free-1-1gb` and Valkey 9.1.5 `free-1`) do not provide VPC peering, private networking, IP allowlists, customer-managed KMS, or provider SLAs.
When adopting this profile instead of private-network datastores, every control and limitation below applies explicitly:

- **PostgreSQL strict TLS and no-volume CA delivery:** Configure server-only `DATABASE_CA_CERT` (PEM certificate string, literal or `\n`-escaped, <= 64 KiB) for API, worker, and `migrate-cli` (`packages/database/dist/migrate-cli.js`).
  Pool construction validates X.509 certificates, enforces `rejectUnauthorized: true` with SNI hostname verification (`verify-full` semantics), rejects insecure `sslmode`/`ssl` downgrades (`disable`, `allow`, `prefer`, `verify-ca`, `no-verify`, `false`, `0`), duplicate TLS query parameters, and conflicting `sslrootcert`, and never uses `rejectUnauthorized: false`.
  Realtime never receives `DATABASE_URL` or `DATABASE_CA_CERT` (and `loadConfig("realtime")` strips both).
- **PostgreSQL roles, rotation, and connection budget:** Create a dedicated empty application database with distinct least-privilege runtime versus migration roles and documented credential rotation.
  Keep concurrent pools within the 20-connection Free limit (`API 5 + Worker 5 + Migrator 1 = 11`, leaving sequential rollout and admin headroom).
- **Valkey strict TLS, ACLs, and memory ceiling:** Use `rediss://` with verified public certificate roots, hostname validation, authentication, and `noeviction`.
  Observed Aiven Free Valkey 9.1.5 exposes `311,427,072`-byte `maxmemory`, denies `CONFIG GET` via managed ACLs, runs Lua and BullMQ 6.5 cleanly, disables AOF, and enables frequent local snapshots plus 12-hour backups.
- **Explicit loss, rollback, and fail-closed policy:** Writes after the latest available Valkey backup (12-hour schedule, no hard RPO or SLA) can be lost on abrupt failure or inactivity power-off; a graceful power-off/on recovery does not prove zero loss or a 10-minute RPO.
  PostgreSQL `transport_tickets` (SHA-256 digests only, no raw tickets/JWTs/transcripts) fences consumed tickets and released grants fail-closed across Valkey rollback; clients obtain fresh tickets and reconcile PostgreSQL history.
  Lost acknowledged BullMQ jobs expire into explicit user-visible interruption for ordinary retry without duplicate provider inference.
  PostgreSQL rollback/restore targets an isolated destination with fresh ephemeral Valkey state.
- **Recorded open Free-tier limitations:** Absence of VPC peering, IP allowlisting, customer-managed KMS, and provider SLA on Free tiers must remain explicitly recorded as open constraints, and adopting public managed-TLS datastores never relaxes private Railway internal realtime-to-API transport or operational port isolation.

### Public TLS, proxy, CORS, authorization, and WebSocket tickets

Fastify listeners terminate plain HTTP behind platform ingress and do not enable `trustProxy` by default.
Document ingress TLS termination, WebSocket upgrade handling, and proxy idle timeouts before executing these checks.
CORS response headers govern browser behavior only and must never be treated as proof of server authorization.

- [ ] Public TLS certificates and hostnames validate cleanly for Web, API, and Realtime, and plaintext HTTP requests either redirect to HTTPS or are rejected at ingress.
- [ ] Ingress permits WebSocket upgrades on `/v1/connect` and `/v1/voice/audio`, and proxy idle timeouts exceed configured heartbeats (`REALTIME_HEARTBEAT_MS`, `VOICE_HEARTBEAT_MS`) so idle connections survive heartbeat intervals.
- [ ] Spoofed `Forwarded`, `X-Forwarded-For`, `X-Forwarded-Host`, and `X-Forwarded-Proto` headers have no effect on authentication, origin enforcement, authorization, or response links.
- [ ] Preflight (`OPTIONS`) and REST requests from the exact allowed frontend `Origin` return matching `Access-Control-Allow-Origin`, explicit `Authorization`/`Content-Type` allowlists, `Location` exposure, and no `Access-Control-Allow-Credentials: true`.
- [ ] Preflight and REST requests from a foreign `Origin` receive no `Access-Control-Allow-Origin` allowance, and malformed `OPTIONS` requests missing `Origin` or `Access-Control-Request-Method` return safe JSON `400 INVALID_INPUT`.
- [ ] Unauthenticated REST requests fail with `401 UNAUTHORIZED` and `WWW-Authenticate: Bearer`, and authenticated cross-owner requests (Account B targeting Account A's conversation, messages, or voice session) are denied without leaking state or content.
- [ ] On both `/v1/connect` and `/v1/voice/audio`, a valid one-use ticket upgrades with the exact allowed `Origin`, while expired tickets, replayed (already-redeemed) tickets, and missing or wrong `Origin` headers are rejected.

### Secret handling and ingress redaction audit

Separate public build-time configuration from server-only runtime secrets and verify redaction outside the application process.
Application Pino logs already exclude URLs, queries, headers, and payloads, but safe application logs alone do not prove that ingress, CDN, proxy, or platform access logs redact secrets.
Both `/v1/connect?ticket=...` and `/v1/voice/audio?ticket=...` carry one-use tickets in query strings, and REST requests carry Clerk bearer headers.

| Secret / variable reference                                                                                                                                     | Injection stage                       | Consuming services                        | Platform store / scope       | Rotation procedure documented |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------- | ---------------------------- | ----------------------------- |
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL`, optional `NEXT_PUBLIC_SENTRY_DSN` | Build-time public config (non-secret) | Web                                       | Build env                    | Rebuild frontend to change    |
| `CLERK_SECRET_KEY`, `CLERK_AUTHORIZED_PARTIES`, optional `CLERK_JWT_KEY` and `CLERK_JWT_ISSUER_DOMAIN`                                                          | Runtime-only secret / config          | Web, API (origins also in Realtime)       | `<store reference>`          | `<procedure / cadence>`       |
| `DATABASE_URL`, optional `DATABASE_CA_CERT`                                                                                                                     | Runtime-only secret / TLS CA          | API, worker, migration job (not realtime) | `<store reference>`          | `<procedure / cadence>`       |
| `REDIS_URL`                                                                                                                                                     | Runtime-only secret                   | API, worker, realtime                     | `<store reference>`          | `<procedure / cadence>`       |
| Text provider key, `GOOGLE_GENERATIVE_AI_API_KEY`                                                                                                               | Runtime-only secret                   | Worker (text), API (voice)                | `<store reference>`          | `<procedure / cadence>`       |
| `REALTIME_INTERNAL_SECRET`                                                                                                                                      | Runtime-only secret                   | API, realtime                             | `<store reference>`          | `<procedure / cadence>`       |
| `METRICS_BEARER_TOKEN`                                                                                                                                          | Runtime-only secret                   | API, worker, realtime, scraper            | `<store reference>`          | `<procedure / cadence>`       |
| Optional `SENTRY_DSN`                                                                                                                                           | Runtime-only config                   | Web server/edge only                      | `<store reference or unset>` | `<procedure or disabled>`     |

- [ ] Build-time public variables contain zero server, provider, database, Redis, internal realtime, or metrics secrets.
- [ ] Platform secret store inventory is reviewed with references and least-privilege scopes only (zero secret values copied into docs, issues, or command history).
- [ ] Rotation procedures are documented for `METRICS_BEARER_TOKEN`, `REALTIME_INTERNAL_SECRET`, Clerk, provider, database, and Redis credentials.
- [ ] Built client bundles, static assets, and container images are inspected to confirm `.env`, `.local-observability/`, private scrape configs, and runtime secrets are absent (acknowledging `.dockerignore` alone does not prove hosted build-pipeline behavior).
- [ ] Deployed ingress, proxy, and platform access logs are inspected after live test traffic to prove they strip or omit WebSocket `?ticket=...` query strings, `Authorization` headers, cookies, and request/response payloads.
- [ ] Redis network access controls and any persisted snapshots/backups protect stored grant records that hold bearer authorization.

### Metrics, collector access, retention, and outage degradation

Verify metrics protection independently across API, worker, and realtime, and confirm telemetry remains non-blocking under collector failure.

- [ ] With `METRICS_BEARER_TOKEN` unset, `GET /metrics` returns `404 NOT_FOUND` on API, worker, and realtime, and `/metrics` is absent from API `/openapi.json`.
- [ ] With `METRICS_BEARER_TOKEN` configured, missing, malformed, or incorrect bearer tokens return `401 UNAUTHORIZED` with no metric body on API, worker, and realtime.
- [ ] With the valid `Authorization: Bearer <token>`, `GET /metrics` returns `200 OK` with `Cache-Control: no-store` and bounded Prometheus text on API, worker, and realtime, and scrapes do not emit self-referential request metrics or logs.
- [ ] `METRICS_BEARER_TOKEN` is distinct from Clerk credentials, provider keys, and `REALTIME_INTERNAL_SECRET`, is never sent to browsers, and fails with `401` if presented to product or `/internal/realtime/*` routes.
- [ ] OTLP ingest endpoints and any trace/metrics collector UIs are restricted to private networking or authenticated operator access (no unauthenticated public plain-HTTP listeners) and receive no application, Clerk, database, Redis, or provider secrets.
- [ ] Effective production trace retention, metrics retention/storage bounds, and application/platform log rotation and retention limits are recorded (distinct from local Compose 2,000-trace and 6 h / 128 MB defaults).
- [ ] Controlled collector outage check: with the configured collector unreachable or failing DNS resolution, a live request still completes durable admission, generation, and delivery without duplicate provider execution, `/health/ready` stays `200`, and service shutdown still finishes within `SHUTDOWN_TIMEOUT_MS` without OOM or forced kill.

### Controlled restart, drain, and recovery

Validate graceful termination and durable recovery on the deployed candidate without manually requeuing completed operations.

- [ ] Database migrations run explicitly before application rollout using the advisory-locked migration entrypoint, and readiness verifies expected schema hashes before serving traffic.
- [ ] Platform termination grace period strictly exceeds the configured `SHUTDOWN_TIMEOUT_MS` (default `10000` ms, maximum `30000` ms) on API, worker, and realtime.
- [ ] Controlled API, worker, and realtime restarts show `/health/ready` transitioning to `503 not_ready` during shutdown intake stop (`preClose`), `runtime.shutdown.started` logged, and clean bounded exit before `runtime.shutdown.deadline`.
- [ ] Controlled worker restart during or around text generation recovers durable state cleanly with no duplicate provider execution and no manual requeue of completed work.
- [ ] Controlled realtime restart closes client sockets cleanly; the client obtains a fresh one-use ticket, reconnects, and reconciles durable history/snapshot state without lost messages.
- [ ] Controlled API restart during an active Gemini voice session interrupts and settles the durable session cleanly without automatically reopening the microphone or replaying provider generation.

### Deployed end-to-end text and voice correlation receipt

Complete one redacted receipt against the deployed candidate covering both a text turn and a Gemini voice turn.
Record only safe server-generated IDs, timestamps, and closed categories; never paste prompts, transcripts, titles, tickets, tokens, or raw exceptions.

```markdown
## Deployed correlation receipt (<YYYY-MM-DDTHH:MM:SSZ>)

- Commit SHA / digests: `<sha> / <web> / <api> / <worker> / <realtime>`
- Operator / environment: `<operator> / <environment>`
- Active `TRACE_SAMPLE_RATIO`: `<ratio>`

### Text turn

- `conversationId`: `<uuid>`
- Admission `requestId`: `<uuid>` (`command.admit.finished`)
- `operationId`: `<uuid>`
- User `messageId` / Assistant `messageId`: `<uuid>` / `<uuid>`
- Durable outbox `eventId`s: `<uuid-list>`
- Trace ID and verified causal stages: `<traceId>` (`command.admit` -> `job.publish` -> `job.execute` -> `provider.generate` -> `operation.finalize` -> `event.publish` -> `event.deliver`)

### Gemini voice turn

- `conversationId`: `<uuid>`
- Voice admission `requestId`: `<uuid>` (`voice.admit.finished`)
- Audio-ticket `requestId`: `<uuid>`
- `operationId` (voice session ID): `<uuid>`
- User `messageId` / Assistant `messageId`: `<uuid>` / `<uuid>`
- Durable outbox `eventId`s: `<uuid-list>`
- Trace ID(s) and verified parent/identity edges: `<traceId(s)>` (`voice.admit`; audio-ticket redemption -> `voice.activity` -> `provider.generate` / `voice.transcribe` -> `voice.finalize` -> `voice.playback` -> `voice.end`; outbox `event.publish` -> realtime `event.deliver`)
- Playback and interruption semantics verified: exact playback acknowledgement (`voice.playback`) completed the assistant message; interruption after completed user transcription preserved the completed user message and settled the assistant message as interrupted.

### Verification summary

- Collector ingestion and bounded metrics: `<verified traces/counters; conversations_active_connections returned to 0>`
- Privacy audit (app logs, traces, metrics, and ingress/platform logs): `<no canary prompts, transcripts, titles, tickets, Authorization headers, cookies, or provider secrets found>`
- Honest limits noted: absent spans can reflect configured sampling (`TRACE_SAMPLE_RATIO`), bounded exporter queue loss, or collector outage rather than lost durable state; `event.deliver` confirms server WebSocket send completion only, not browser rendering, audio playback, or human hearing.
```

- [ ] One deployed text turn and one deployed Gemini voice turn are traced end to end using the receipt template above with verified parent edges and matching `requestId`, `operationId`, `messageId`, and `eventId` values.
- [ ] Voice receipt confirms exact playback acknowledgement (`voice.playback`) for assistant completion and preservation of a completed user message with an interrupted assistant message upon interruption.
- [ ] Collector ingestion, bounded metrics increments, active connection gauge return to `0`, and privacy checks across application logs, exported spans, metrics text, and ingress/platform logs all pass.
- [ ] Receipt records effective `TRACE_SAMPLE_RATIO`, sampling/missing-span limits, and the explicit disclaimer that server send completion proves neither browser rendering nor human hearing.

## Optional frontend error summaries

Frontend diagnostics are disabled without configured DSNs: `NEXT_PUBLIC_SENTRY_DSN` enables the browser, while server-only `SENTRY_DSN` enables Next.js Node/edge diagnostics. Missing or invalid values skip SDK initialization. Accepted DSNs use HTTPS, an alphanumeric public key, a host and a numeric project ID (an optional plain path prefix is supported); credentials other than the public key, whitespace/control characters, backslashes, query and fragment are rejected. The browser DSN is public configuration, not an application/provider secret. Changing public configuration requires rebuilding the frontend. Never paste real configuration or captures into issues, examples or test commands.

The pinned Sentry 10.78.0 SDK uses its public BrowserClient, NodeClient and VercelEdgeClient directly, bound with an empty integration list and stack parser. Convenience initializers are deliberately bypassed: Node initialization can enable a separate Spotlight sender and tracing from ambient SDK environment variables, while Edge initialization installs global error handlers despite an empty integration list. Explicit clients retain error capture/serialization without those bootstrap paths; Spotlight is also explicitly disabled. Automatic HTTP/console/user/session/context collection, Node OpenTelemetry setup, tracing/propagation, logs, metrics, replay and client reports are disabled. There is no source-map upload, tunnel or connectivity check. The two installation demonstration routes are removed in every environment; visiting a removed route through Clerk middleware may first require authentication, which is not proof of a route's existence or an HTTP 404.

Explicit global-render and Next.js request-error hooks report only `render_error` or `request_error`. Other captures become `application_error`. Private owned markers select these categories; raw caught errors and request arguments are never forwarded by those hooks. A final transport rebuilds every exported error from a closed runtime/failure category, fixed application message/severity/platform/grouping and fresh diagnostic identity/time. It discards incoming IDs, timestamps, event/envelope/item headers, SDK metadata, dynamic tags, user/domain identities, exceptions/stacks, URLs, breadcrumbs, titles and message content. Sessions, reports, attachments, transactions/spans, profiles, logs, metrics, replay, feedback/check-ins and unknown envelope types are dropped. This final boundary is necessary because SDK enrichment and attachments occur after the error event hook, and several envelope types do not use that hook.

The resulting Sentry issue tells an operator which fixed failure category occurred in which frontend runtime and approximately when. It supplies no stack/source location, user identity, conversation/request identity or browser-to-service trace. Use service request/operation diagnostics for durable flow investigation. No event or error text is safe merely because the SDK labels it an exception. Diagnostic initialization/capture failures are contained; the SDK processing/transport buffers hold at most eight entries, outgoing requests have a 750 ms deadline and abort, and transport flush is capped at that deadline. Export uses POST with omitted credentials/referrer and rejected redirects; it neither retries a domain command nor becomes a readiness dependency.

## Frontend API configuration

`NEXT_PUBLIC_API_URL` is an origin, not a `/v1` prefix. Production requires an explicitly configured HTTPS origin. An optional root slash is normalized away before the existing API client appends `/v1/...`. Literal HTTP(S) authority syntax is required; parser-repaired separators, all raw whitespace/control characters/backslashes, any `@`/`?`/`#` delimiter (even empty), non-root paths, empty ports and malformed URLs are rejected. Values are never trimmed. Errors contain only `NEXT_PUBLIC_API_URL`. Validation happens before workspace client/store creation and its first authenticated request; the build alone does not prove deployed runtime settings.

Development/test keep `http://localhost:4300` only when the value is absent. Explicit empty/invalid values fail. HTTP permits only literal `localhost`, `127.0.0.1` or `[::1]`, optionally with a numeric port; HTTPS is also usable. Production never falls back to localhost. Clerk/CORS/ownership/ticket/WSS contracts are unchanged, and this validation supplies no certificate/proxy/cloud evidence.

## Reproduce frontend privacy checks locally

Run `pnpm --filter web test`, `pnpm --filter web typecheck` and `pnpm --filter web lint` after a frozen installation. The existing test command discovers the separate config/privacy regressions. They exercise the production initializer, real installed Next.js Node SDK and SDK serializer with synthetic DSNs, an in-memory receiver and content/secret/URL/header/stack canaries. Tests cover enrichment after the event hook, attachments, non-error/unknown envelopes, disabled/invalid setup, closed categories, retained control outcomes, transport rejection/timeouts and finite concurrent request/abort behavior. Hostile Spotlight/sampling/trace/baggage environment settings must not add senders, change sampling or alter propagation state. Edge error/rejection handlers must remain unchanged. Those two initialization regressions fail on the original implementation and pass with explicit clients, with network access blocked in both runs. No Sentry/application/provider endpoint is contacted. The edge-specific installed entrypoint is exercised in a Node host; that is not actual edge deployment evidence.

`apps/web/test/diagnostics-browser.ts` exports a browser check for bundling with esbuild's browser platform and running in a fresh browser profile. Match Next.js's production browser environment definitions/process shim when using standalone esbuild; bundling the framework's Node-only code is not a browser SDK test. The helper uses the actual browser SDK with an in-memory receiver, checks four safe error envelopes, disabled output and unchanged console/error/rejection handlers. Permit only the owned loopback fixture origin and reject any external request in the browser runner. Browser tooling is supplied externally for the current manual check; no new repository dependency or hosted/browser CI pass is claimed. Existing workspace interaction checks remain separately reproducible through its standalone fixture.

Primary sources for this boundary: [pinned core client and alternate envelope paths](https://github.com/getsentry/sentry-javascript/blob/10.78.0/packages/core/src/client.ts), [event enrichment](https://github.com/getsentry/sentry-javascript/blob/10.78.0/packages/core/src/envelope.ts), [SDK transport and serialization](https://github.com/getsentry/sentry-javascript/blob/10.78.0/packages/core/src/transports/base.ts), [Next.js browser initialization](https://github.com/getsentry/sentry-javascript/blob/10.78.0/packages/nextjs/src/client/index.ts), [Node initialization](https://github.com/getsentry/sentry-javascript/blob/10.78.0/packages/nextjs/src/server/index.ts) and [edge initialization](https://github.com/getsentry/sentry-javascript/blob/10.78.0/packages/nextjs/src/edge/index.ts). Options express collection intent; synthetic serialized-output tests establish what the tested version actually exports.

Primary guidance: [OpenTelemetry propagation](https://opentelemetry.io/docs/languages/js/propagation/), [Prometheus naming/cardinality](https://prometheus.io/docs/practices/naming/), [Jaeger 2.22 quick start](https://www.jaegertracing.io/docs/2.22/getting-started/) and [Prometheus Docker setup](https://prometheus.io/docs/prometheus/latest/installation/).
