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
  - "Owner-accessible deployment target with verified zero-charge capacity for the accepted topology; Railway signup/access unavailable and documented Free limits do not fit the direct service mapping."
  - "Coordinator execution of static packaging tests, lint and synthetic Docker build/startup verification for the prepared web and services targets."
issues: [26]
---

# Plan: Release deployment preparation and evidence

## Scope

Prepare production packaging and provider-neutral configuration for the existing separate web/API/worker/realtime services, then verify an authorized deployment. Railway remains the initial target. The current deliverable is the source-pinned [readiness investigation](../docs/deployment-readiness.md); no runtime behavior or architecture change is accepted through this document. Parent owns release integration and acceptance. Cutover/data-retirement and production-observability work remain with their assigned owners.

## Implements

- Architecture: independently runnable services, explicit migrations, durable PostgreSQL/Redis operations and honest deployment evidence.
- Service foundation: dependency readiness, safe configuration and bounded shutdown.
- Observability: production HTTPS/WSS, explicit private transport, untrusted forwarded headers by default and secret-safe operational evidence.

## Approach

1. Review the readiness document's exact configuration matrix, cost/capacity blockers and proposed packaging seam. Record acceptance before implementation; any newly required behavioral policy must first enter the owning spec through parent review.
2. After seam acceptance, add a production Next build/start image and explicit backend target/release configuration using synthetic public variables. Preserve local Compose behavior and secret exclusion. Assess dual-stack private-network compatibility without assuming a URL query changes Redis options.
3. Run coordinated local image/configuration checks. Establish migrator ordering, port bindings, readiness, drain budgets and persistent-volume expectations without provisioning resources.
4. Resolve target access and zero-charge feasibility before any deployment action. Separately approve required domain/Clerk and secret-store configuration; retain existing authorized Gemini free-tier boundary.
5. Deploy the reviewed artifacts only after gates clear. Record real TLS/WSS/private connectivity, release/migration/health/drain and persistence evidence, coordinated with cutover and production-observability owners.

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

- Direct six-service/two-volume topology exceeds documented Railway Free limits.
  Trial capacity/time limits are not an accepted workaround.
- Production `web` Docker packaging (`web-builder` and `web` stages in `Dockerfile`) and static checks (`scripts/test/deployment-packaging.test.mjs`) passed local synthetic `colima` builds and non-root `/sign-in` smoke startup; cloud target build/rollout remains unrun.
- Private address-family compatibility (`redisConnectionOptions` in `packages/service-runtime/src/config.ts` omits `family` and query forwarding), actual proxy behavior and provider outbound availability require target evidence.
- Existing local lifecycle verification does not establish cloud persistence, backup restore, authentication domains or deployed diagnostics.

## Notes

Investigation started from `39757767249e574fd7ba4ca3e25afaec3f209126`.
Production `web` Docker stages (`web-builder` -> `web`) were added to `Dockerfile` as the final non-root production target while keeping `services` and `frontend` intact for `docker-compose.yml`, and static packaging checks were added in `scripts/test/deployment-packaging.test.mjs` (5/5 pass, `services:gate-lint` 0 warnings).
Synthetic local `colima` Docker builds for `--target services` and `--target web` passed as non-root `uid=1000(node)` with zero embedded secrets, and `/sign-in` returned `HTTP/1.1 200 OK` on custom `PORT=3100` without leaking synthetic runtime secrets.
Backend runtime defaults (including `redisConnectionOptions`) and `docker-compose.yml` were left unchanged.
No owner environment/credentials, cloud account, AWS configuration, live inference, microphone or Convex operations were accessed.
The plan remains planned with explicit external awaits and unchecked deployment/cloud verification gates until authorized zero-charge hosting and deployed evidence are recorded.

## Follow-ups

Tracked as: #26 deployment gates and the parent-owned cutover/production-observability work. No completed predecessor plan is modified.
