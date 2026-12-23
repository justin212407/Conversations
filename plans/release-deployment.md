---
status: planned
depends:
  [
    service-foundation,
    production-transport-validation,
    lifecycle-evidence-reconciliation,
  ]
specs:
  - specs/architecture.md
  - specs/behaviors/service-foundation.md
  - specs/behaviors/observability.md
awaits:
  - "Sustainable no-payment hosting for the accepted services; Railway Trial preview was deployed and paused; actual Free activation, sustainable usage within the documented $5 credit, and Free-region latency/private networking remain unverified."
issues: [26]
---

# Plan: Release deployment preparation and evidence

## Scope

Prepare production packaging and provider-neutral configuration for the existing separate web/API/worker/realtime services, then verify an authorized deployment.
Railway was the initial Trial-preview target; a sustainable accepted release target remains unresolved.
The current deliverables are the source-pinned [readiness investigation](../docs/deployment-readiness.md), the production `web` Dockerfile stages (`web-builder` and `web`), and the static and synthetic local packaging verification, supplemented by the dated Trial evidence below; no runtime behavior or architecture change is accepted through this plan.
Parent owns release integration and acceptance.
Cutover/data-retirement and production-observability work remain with their assigned owners.

## Implements

- Architecture: independently runnable services, explicit migrations, durable PostgreSQL/Redis operations and honest deployment evidence.
- Service foundation: dependency readiness, safe configuration and bounded shutdown.
- Observability: production HTTPS/WSS, explicit private transport, untrusted forwarded headers by default and secret-safe operational evidence.

## Approach

1. Review the readiness document's exact configuration matrix, cost/capacity blockers and proposed packaging seam.
   Record acceptance before implementation; any newly required behavioral policy must first enter the owning spec through parent review.
2. After seam acceptance, add a production Next build/start image and explicit backend target/release configuration using synthetic public variables.
   Preserve local Compose behavior and secret exclusion.
   Assess dual-stack private-network compatibility without assuming a URL query changes Redis options.
3. Run coordinated local image/configuration checks.
   Establish migrator ordering, port bindings, readiness, drain budgets and persistent-volume expectations without provisioning resources.
4. Resolve target access and zero-charge feasibility before any deployment action.
   Separately approve required domain/Clerk and secret-store configuration; retain existing authorized Gemini free-tier boundary.
5. Deploy the reviewed artifacts only after gates clear.
   Record real TLS/WSS/private connectivity, release/migration/health/drain and persistence evidence, coordinated with cutover and production-observability owners.

## Validation

- [x] Source-pinned readiness report maps runtime units, environment contracts, migrations, persistence, health/drain and transport gaps to actual files.
- [x] Current primary Railway sources distinguish recurring free allowance from time-bounded trial and identify service/volume constraints without promising a free architecture.
- [ ] Parent accepts the bounded packaging/configuration seam and any required specification amendment.
- [x] Production web and explicit backend artifacts build and start under synthetic configuration; no secrets enter images or browser bundles.
- [ ] Release configuration gates API/worker on successful explicit migration and documents rollback compatibility, private addressing and termination grace.
- [ ] Owner-accessible target and actual entitlements prove the accepted deployment can proceed within the strict zero-expenditure constraint.
- [ ] Actual deployed HTTPS/WSS, private transport, scoped secrets, readiness/drain and durable recovery evidence is recorded at the reviewed source/image revision.
- [ ] Parent reconciles #26 and remaining #24 evidence with cutover/observability owners; no configuration-only result is reported as deployment success.

## Risks / unknowns

- The original direct six-service/two-volume topology exceeded the limits recorded in the initial investigation; the later external-datastore Trial topology and current plan entitlement require separate verification.
  Trial capacity/time limits are not an accepted workaround.
- Production `web` Docker packaging (`web-builder` and `web` stages in `Dockerfile`) and static checks (`scripts/test/deployment-packaging.test.mjs`) passed local synthetic `colima` builds and non-root `/sign-in` smoke startup; cloud target build/rollout was unrun at the original investigation; later Trial deployments are separately recorded below.
- Private address-family compatibility (`redisConnectionOptions` in `packages/service-runtime/src/config.ts` omits `family` and query forwarding), actual proxy behavior and provider outbound availability require target evidence.
- Existing local lifecycle verification does not establish cloud persistence, backup restore, authentication domains or deployed diagnostics.

## Notes

Reconciliation, 2026-12-21: PRs #71–#74 supplied diagnostics, managed datastore
TLS, standalone backend packaging, strict Clerk proxy issuer support and a
bounded realtime timeout correction. The authorized Trial preview ran hosted
text/security/restart/restore checks before its backends were deliberately paused.
See [dated evidence](../docs/hosted-preview-evidence.md) and the
[Trial operations procedure](../docs/hosted-preview-operations.md).
The December 21 primary-source recheck corrected the stale $1 allowance to $5
recurring Free credit; the $4.70 forecast may fit with only about $0.30 headroom.
Actual Free activation, sustained usage/cap behavior and Free-region latency/private
networking remain unverified; no consolidation or polling rewrite follows merely
from the old allowance comparison.
The reviewed December 23 backend preserved both assistant replies when Stop
overlapped playback settlement in the generated-input rehearsal. The owner
heard both replies on the earlier backend, which saved both as interrupted.
The physical retest of saved completion, intermittent readiness/provider
behavior and recurring Free qualification remain open. [Dated voice receipts](../docs/hosted-preview-evidence.md#hosted-voice-results)
The production acceptance boxes stay open. The original cloud investigation
below is historical.

Investigation started from `39757767249e574fd7ba4ca3e25afaec3f209126`.
Production `web` Docker stages (`web-builder` -> `web`) were added to `Dockerfile` as the final non-root production target while keeping `services` and `frontend` intact for `docker-compose.yml`, and static packaging checks were added in `scripts/test/deployment-packaging.test.mjs` (pass with `services:gate-lint` 0 warnings).
Synthetic local `colima` Docker builds for `--target services` and `--target web` passed as non-root `uid=1000(node)` with zero embedded secrets, and `/sign-in` returned `HTTP/1.1 200 OK` on custom `PORT=3100` without leaking synthetic runtime secrets.
Backend runtime defaults (including `redisConnectionOptions`) and `docker-compose.yml` were left unchanged.
No owner environment/credentials, cloud account, AWS configuration, live inference, microphone or Convex operations were accessed.
The plan remains planned with explicit external awaits and unchecked deployment/cloud verification gates until authorized zero-charge hosting and deployed evidence are recorded.

## Follow-ups

Tracked as: #26 deployment gates and the parent-owned cutover/production-observability work.
No completed predecessor plan is modified.
