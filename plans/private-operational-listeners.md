---
status: done
depends: [redis-snapshot-fencing]
specs:
  - specs/behaviors/operational-listeners.md
  - specs/behaviors/observability.md
  - specs/behaviors/service-foundation.md
issues: [66, 24, 26]
pr: 67
---

# Plan: Separate public and private operational listeners

## Scope

Add opt-in listener separation inside API/realtime so the existing operational
runbook can be implemented on the proposed cardless topology without a fourth
core service or paid ingress filtering. Preserve default local behavior, worker
ownership, public contracts, diagnostics and bounded shutdown. This plan neither
selects/provisions hosts nor accepts managed TLS or actual network isolation.

## Implements

- Operational listeners: distinct ports and route/upgrade boundaries, one shared
  process/resource owner, safe startup rollback and joined shutdown.
- Observability: operational routes stay off public application ingress, while
  existing bearer guards and private transport policies remain.
- Service foundation: backwards-compatible configuration, shared dependency
  readiness and the existing shutdown deadline.

## Approach

1. Review the specification and lifecycle design against pinned Fastify/runtime
   behavior before implementation. Keep operational identity server-owned rather
   than derived from caller headers.
2. Implement optional `PUBLIC_PORT` validation and the two-listener lifecycle;
   retain single-listener API/realtime/worker defaults.
3. Enforce each route/upgrade boundary, shared metrics/readiness ownership and
   accurate public OpenAPI, with fail-closed error/privacy behavior.
4. Exercise real sockets, both bind-failure positions, inflight requests, private
   credentials, header/path/upgrade attacks and existing full regression gates.
5. Document Railway `PORT` healthcheck versus explicit public target-port mapping,
   private addressing and actual deployed checks. Publish current PR media and
   exact-head reviews/CI/free-model proof before normal merge.

## Validation

- [x] Specification/design accepted; configuration rejects invalid/equal ports
      and worker misuse without leaking values; default mode is unchanged.
- [x] Actual public/private HTTP and WebSocket tests enforce route boundaries,
      including malicious headers/targets and valid credentials on wrong ports.
- [x] Private auth/metrics, disabled metrics and shared dependency readiness/
      registry semantics pass without duplicate resources or telemetry owners.
- [x] Startup failure on either port and bounded shutdown join all owned sockets,
      listeners, handlers and resources exactly once, with truthful failure.
- [x] Relevant service/voice/text/privacy/browser regressions pass; docs clearly
      distinguish local boundaries from actual platform isolation/TLS evidence.
- [ ] Embedded current media, final independent and separate free-model reviews,
      required hosted checks and normal exact-head merge are recorded.

## Risks / unknowns

- A second socket server must preserve Fastify routing/hooks without a second
  resource owner. Verify supported APIs in the pinned library, not assumptions.
- Railway healthcheck/private mesh binding and public target-port behavior need
  real deployment evidence; no undocumented healthcheck-port setting is assumed.
- Managed datastore public TLS is a separate trust-profile decision. This feature
  does not silently relax the existing runbook's datastore/network requirements.

## Notes

Starts after merged PR #65 at `793e3c0ae7689daf3c6d455cd4bc78086d9b9fdc`.
Current primary Railway docs support healthchecks on `PORT` and separate public
domain target ports; Free has no Edge Rules allowance. Research PR #63 is still
conditional. Existing Convex data and owner databases remain untouched.

Functional `284f13a` passes 392 native service tests and the actual Linux harness,
TLS/listener, default/split browser, lifecycle and three-control shutdown gates.
Hosted run `49136592460` passes all three required jobs. Both independent axes and the
actual separate free Glyph review approve that functional source. Current screenshots
and a silent split-mode full-flow recording are embedded in PR #67; remote assets
match and 50 temporary media/frame files were removed. See the
[verification receipt](../docs/operational-listener-verification.md) for exact
scope, inherited tooling failures and external acceptance limits.

The final publication checkbox deliberately remains unchecked in this frozen
pre-merge receipt: final closeout-head review/CI and normal exact-head merge cannot
be preclaimed. They are mandatory external gates recorded in PR #67/issue #66 before
closure; no dependent implementation starts before the actual merge.

## Follow-ups

Tracked as #66 final publication/merge receipt, #24/#26 actual deployment
acceptance and #64 managed-service compatibility/recovery policy. None is
silently counted as production acceptance by this completed local feature.
