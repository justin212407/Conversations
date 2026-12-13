# Separate operational listener verification

[PR #67](https://github.com/justin212407/Conversations/pull/67) implements the
[listener contract](../specs/behaviors/operational-listeners.md) after merged
PR #65. Functional source is `284f13aaef501d78a689aa4f875e349d4cc96d44`.
This is local/CI evidence, not deployed network or identity acceptance.

## Architecture and user flow

`packages/service-runtime/src/listeners.ts` adds an optional operations HTTP
socket to the existing Fastify router. A server-owned request marker separates
operational and application routes before authorization/CORS. `config.ts`
validates distinct `PORT`/`PUBLIC_PORT` for API/realtime and rejects worker use.
`start.ts` and `health.ts` bind/roll back both sockets, share readiness and
diagnostics, join shutdown and attempt every cleanup exactly once.
`apps/api/src/app.ts` excludes operational paths from public OpenAPI. No new
service, database owner, credential bypass or inference retry is introduced.

The user still signs in, lists/creates conversations, types or starts voice, then
reloads/reopens the same durable history. Only deployment socket routing changes:
public application traffic uses `PUBLIC_PORT`; protected operations and private
realtime authorization use `PORT`. Default single-port behavior remains. See the
[operator mapping](observability.md#separate-operational-listeners).

## Verification

The full native service run passes **392 tests**: shared 7, database 43, runtime 116,
realtime 19, worker 14, provider 85 and API 108. Real TCP/HTTP/WebSocket tests cover
both bind collisions, malicious headers/targets/upgrades, correct credentials on
the wrong port, disabled metrics, shared readiness/registry, inflight drain,
cleanup failure and actual SIGTERM deadlines. Split API voice completes synthetic
PCM/transcription/playout acknowledgement into durable messages; split history
uses the authenticated operational API and reconnects with a fresh ticket.

Actual Linux verification at the same source passes:

- Harness 62/62 and gate lint; scoped TLS/listener 15/15.
- Full default and split browser gates, 81 seconds each: renderer 8 flows, signed
  service UI, provisional/final history, reload/reopen/context, retries, committed
  acknowledgement replay, ownership/session scope and actual socket recovery.
  Split mode additionally verifies public 404/private routing and filtered OpenAPI.
- Service lifecycle 78 seconds: eight exported trace stages, three Prometheus
  targets, four distinct operations, authenticated isolation, replay/retry/restart,
  diagnostic privacy and collector-outage degradation; three graceful exits.
- One shutdown command with all three controls, 201 seconds: healthy export has an
  actual span and ten shipped lookup cases; disabled export has no lookup child;
  real collector DNS outage has an observed query and joined lookup child. All
  API exits are natural, with no remaining children and cleanup=true.

[Hosted run 49136592460](https://github.com/justin212407/Conversations/actions/runs/49136592460)
passes foundation, dependencies and frontend at that exact functional source,
including the full Linux service suite and both browser modes. Independent Spec
and Standards reviews PASS. Separate actual Command Code
`stealth/glyph-cluster:free` APPROVES the exact source, 125580 ms, matching model
start/end, successful end_turn and no tools. Final documentation closeout still
requires its own exact-head reviews/checks before normal merge.

## Tooling failures retained honestly

The first Linux full-suite attempt lacked openssl and hit an existing bounded DNS
cancellation mismatch. Installing openssl resolves the 15 scoped TLS/listener cases;
the successful 392 whole-run count is native, while hosted foundation independently
passes the Linux suite. No failed full local run is renamed a pass.

The disposable verifier's source archive initially had private directory modes
that prevented nonroot migration access. Only its public tracked-source directory
modes were normalized. Colima's BuildKit frontend certificate failure used the
existing working legacy builder, without disabling TLS verification. Both local
browser modes then reached the final trace assertion but timed out because a
repo-relative Jaeger bind was absent on the daemon host. Mapping the exact tracked
config through the authorized shared temporary root resolves it; all trace
assertions remain. A diagnostic observer also interfered with a reserved port in
one lifecycle attempt; it was removed and the clean run passes. No product source,
timeout, assertion, platform precondition or unrelated stack changed to hide these
failures. The frozen archive matches all 507 tracked file checksums.

## Embedded media and external limits

The PR description embeds two current screenshots and a 10.1483-second silent
1280x800 recording: list → create → text → synthetic voice → reload → list/reopen →
continue text → reload. The actual current UI, API, worker, gateway, PostgreSQL
and Redis use separate application/operations sockets. Identity inputs, RSA
fixture identity, replies and oscillator audio are synthetic; no owner secret,
physical microphone, real inference or production Clerk login is recorded.
Six unique completed messages survive reopening with the earlier prefix unchanged.
The operator also verifies six public operations denials, two private application
denials, two private readiness successes and public OpenAPI filtering.

The 46-frame MP4 has one video track and zero audio tracks. GitHub renders all
three assets and remote bytes match local hashes. Exactly 50 temporary files
(three uploads, poster and 46 JPEG frames) were removed after verification; private
metadata/receipts remain. Owned fixture databases/Redis prefixes are cleaned;
disposable verifier resource cleanup is scoped by names/IDs/labels.

Actual provider port targets/probes/private connectivity, production TLS/WSS,
Clerk/DNS/OAuth, managed-datastore trust/recovery profile, private collector access
and platform edge-log ticket/header/cookie privacy remain #24/#26 acceptance.
This feature does not select a host or relax those requirements.
