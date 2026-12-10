# Production observability readiness

This report was produced by the separately requested GPT-6.1 Sol Codex CLI in read-only mode.
The parent saved it as this reviewable handoff after successful CLI completion.
Source inspection is distinct from deployed acceptance; no production check is claimed.

At base `39757767249e574fd7ba4ca3e25afaec3f209126`, #24’s remaining work is **production security and deployed operational evidence**.
Existing local diagnostics do not need another instrumentation project.
This was a read-only source audit; no tests, builds, services, providers or cloud operations ran.

The verified source architecture is Next.js/Clerk → Fastify API → PostgreSQL durable state/handoffs; BullMQ executes text; API owns Gemini voice; Redis carries ephemeral grants/events; realtime authorizes through API and has no database client.
See [architecture.md:11](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/specs/architecture.md#L11).
Recorded local results remain bounded to their stated source, platform and execution dates; they establish no production pass ([lifecycle-evidence.md:25](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/docs/lifecycle-evidence.md#L25)).

The concrete remaining gaps and acceptance checks are:

1. **Public TLS, proxy and both WebSocket routes.**
   Configuration requires HTTPS origins, realtime WSS and voice WSS ([realtime-config.ts:82](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/packages/service-runtime/src/realtime-config.ts#L82), [voice-config.ts:24](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/packages/service-runtime/src/voice-config.ts#L24)).
   The Fastify listener has no TLS or `trustProxy` configuration ([health.ts:79](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/packages/service-runtime/src/health.ts#L79)).
   Before deployment, document ingress termination, permitted backend reachability, forwarded-header handling and upgrade/idle-timeout settings.
   After deployment, verify certificate/hostname validation, HTTP handling, `/v1/connect` and `/v1/voice/audio` upgrades, heartbeat survival and spoofed `Forwarded`/`X-Forwarded-*` headers having no authorization effect.

2. **Origin and authorization enforcement through ingress.**
   API CORS uses exact authorized parties, explicit headers and no cookies ([app.ts:104](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/apps/api/src/app.ts#L104)).
   Realtime checks Origin before upgrade ([gateway.ts:410](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/apps/realtime/src/gateway.ts#L410)).
   Verify deployed allowed-origin preflight, absent allow-origin permission for foreign origins, unauthenticated REST rejection, cross-owner denial and expired/replayed/wrong-Origin tickets on both sockets.
   CORS response policy must not be mistaken for server authorization.

3. **Private networking and secret handling.**
   The two HTTP exceptions default false and declare trust; they do not establish isolation ([config.ts:35](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/packages/service-runtime/src/config.ts#L35), [realtime-config.ts:19](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/packages/service-runtime/src/realtime-config.ts#L19)).
   Require an explicit endpoint/reachability matrix covering API internal routes, worker, Redis, PostgreSQL and collectors.
   Record HTTPS/TLS or the actual private boundary for every connection; database/Redis configuration does not universally require encryption.

   Both WebSocket URLs contain ticket queries, while Redis grants retain bearer authorization ([realtime.ts:107](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/apps/api/src/realtime.ts#L107), [voice-grants.ts:108](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/apps/api/src/voice-grants.ts#L108)).
   Thus ingress/platform logs must exclude queries, authorization, cookies and payloads; Redis access and persisted copies require protection.
   Obtain a redacted secret-reference/permission inventory, build-versus-runtime injection mapping, rotation procedure and client/image leak-check receipt.
   `.dockerignore` excludes environment and private scrape files, but that alone proves no hosted secret-store behavior ([.dockerignore:7](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/.dockerignore#L7)).

4. **Production artifacts are still unspecified.**
   Compose explicitly uses development settings and public HTTP/WS values; the frontend Docker target runs Next development mode ([docker-compose.yml:11](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/docker-compose.yml#L11), [Dockerfile:24](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/Dockerfile#L24)).
   Deployment owners need a production frontend artifact and correct build-time public API/Clerk configuration before rollout.
   Production API-origin validation already exists ([config.ts:2](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/apps/web/modules/workspace/config.ts#L2)).

5. **Metrics and collector operations.**
   `/metrics` implements disabled→404, missing/wrong credential→401 and authenticated no-store output ([health.ts:199](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/packages/service-runtime/src/health.ts#L199)).
   Verify those deployed states, three scrape targets and credential separation from Clerk/internal authorization.
   Collector/UI exposure also needs access restrictions: the local Jaeger configuration has plain HTTP listeners ([jaeger.yml:10](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/ops/observability/jaeger.yml#L10)).

   Source bounds sampling, attributes and export queues ([diagnostics.ts:350](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/packages/service-runtime/src/diagnostics.ts#L350)); local retention is 2,000 traces and Prometheus 6h/128MB with bounded ephemeral storage ([docker-compose.observability.yml:38](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/docker-compose.observability.yml#L38)).
   Production retention, log rotation, operator access and collector transport remain unknown.
   Record effective limits and a deployed outage/shutdown receipt.
   Keep optional external diagnostics disabled unless an existing authorized $0 destination is available.

6. **Migration, restart and recovery evidence.**
   Migrations are explicit, advisory-lock serialized and readiness checks expected hashes ([migrate.ts:11](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/packages/database/src/migrate.ts#L11)).
   Document migration-before-rollout, durable volumes, rollback compatibility and restore procedure.
   Platform termination allowance must exceed the configured application deadline ([start.ts:13](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/packages/service-runtime/src/start.ts#L13)).

   On the deployed candidate, controlled API/worker/realtime restarts must show readiness withdrawal, bounded exits, durable text recovery without duplicate generation, fresh-ticket/snapshot socket recovery and voice interruption without automatic microphone/provider replay.
   Worker cancellation/drain and voice durable-only settlement recovery already exist ([text-runtime.ts:216](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/apps/worker/src/text-runtime.ts#L216), [voice-connection.ts:844](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/apps/api/src/voice-connection.ts#L844)).
   Do not manually requeue completed work.

7. **One deployed text/voice investigation receipt.**
   Follow request/operation/message/event identities through admission, execution, mutation, publication and delivery.
   Voice must preserve exact playback acknowledgement and completed-user/interrupted-assistant semantics ([voice-connection.ts:754](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/apps/api/src/voice-connection.ts#L754)).
   Confirm collector ingestion, bounded metrics, released connections and privacy at application **and ingress** boundaries.
   Record sampling/missing-span limits; server send completion proves neither browser rendering nor human hearing.

Recommended parent-owned PR seams are: production artifact/configuration changes; operational checklist/runbook additions to [observability.md:79](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/docs/observability.md#L79); then a source-pinned deployed evidence closeout.
Existing historical plans should remain frozen.

Runbook drafting, cutover/widget work and production configuration preparation can proceed in parallel.
Sequential gates are: freeze candidate → provision nothing beyond authorized existing capacity → migrate/deploy → validate security/recovery/turn diagnostics → satisfy #24’s two remaining criteria → reconcile #26’s final release gate.
#26 deployment execution must not wait for #24 closure; #24 closure consumes that execution’s evidence ([observability-voice-completion.md:18](https://github.com/justin212407/Conversations/blob/39757767249e574fd7ba4ca3e25afaec3f209126/plans/observability-voice-completion.md#L18)).

Required inputs are existing Railway access, confirmed $0 capacity, domains/ingress topology, existing secret references, private-network boundaries, retention/restore policy and an authorized acceptance operator.
Railway access is unavailable; deployed proof is therefore genuinely blocked.
No target switch, paid fallback, new resources or credentials is implied.
Historical free-provider acceptance does not guarantee current free quota.

Repository read-only commands used included `git rev-parse --show-toplevel HEAD`, `git status --short`, `git ls-tree -r --name-only 39757767249e574fd7ba4ca3e25afaec3f209126`, `git show 39757767249e574fd7ba4ca3e25afaec3f209126:<path> | nl -ba`, targeted `sed -n` ranges, `rg --files`, `rg -n`, `wc -l` and `head`.
No files changed.

## Acceptance runbook cross-reference

The operator checklists and redacted receipt templates covering items 1 through 7 above now live in [Production security and observability acceptance](./observability.md#production-security-and-observability-acceptance).
All deployed acceptance items remain unchecked and unverified until executed against an actual deployed `#26` candidate.
