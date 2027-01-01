---
status: blocked
depends: [preview-evidence-december-refresh, production-transport-validation]
specs:
  - specs/architecture.md
  - specs/behaviors/observability.md
  - specs/behaviors/managed-datastore-profile.md
awaits:
  - "Railway workspace Trial expiry and the Free option on the Plans page. Collect recurring entitlement, measured usage and deployment results after activation."
issues: [90, 26, 24]
---

# Plan: Qualify recurring Railway Free for Slice 1

## Scope

Prepare the record for evaluating the current three-service topology on Railway
Free. After actual activation, record the deployed candidate and reconcile its
entitlement, capacity, lifecycle, security, and recovery evidence with the
[release deployment](release-deployment.md) and
[production observability](release-production-observability.md) plans.

## Implements

- [Architecture](../specs/architecture.md#release-cutover) governs the deployed
  lifecycle and independent service boundaries.
- [Observability](../specs/behaviors/observability.md#security-configuration)
  governs the public ingress, private operational paths, and scoped diagnostics.
- [Managed datastore profile](../specs/behaviors/managed-datastore-profile.md)
  governs verified datastore transport, recovery, and secret boundaries.

## Approach

1. Prepare a source-pinned [qualification record](../docs/railway-free-qualification.md)
   linked from the existing Free transition runbook.
2. After the Trial ends, follow the runbook to verify recurring entitlement and
   repeat the release checks on the reviewed candidate.
3. Record measured usage and assumptions, recovery and rollback results, and any
   unresolved gates. Keep this plan blocked until the Free option becomes available.

## Validation

- [ ] The runbook links a reviewed qualification record with separate historical
      Trial and actual Free evidence.
- [ ] The workspace and reviewed deployment confirm recurring Free, payment
      method status, cap behavior, and representative usage within the allowance.
- [ ] The accepted candidate passes the deployed lifecycle, security, and
      recovery checks, with matching source and deployment identifiers.

## Risks / unknowns

- The assigned Free region may differ from the Trial region. Private links,
  outbound datastore reachability, and cold wake need candidate evidence.
- Existing Trial measurements leave limited projected headroom. Confirm fit on
  actual Free usage before accepting the intended operating schedule.

## Follow-ups

- [#26](https://github.com/justin212407/Conversations/issues/26) owns release
  cutover and final candidate acceptance.
- [#24](https://github.com/justin212407/Conversations/issues/24) owns final
  production security and observability evidence.
