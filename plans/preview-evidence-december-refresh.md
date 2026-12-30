---
status: done
depends: [hosted-preview-evidence-reconciliation, voice-reply-ownership-latency]
specs:
  - specs/architecture.md
  - specs/behaviors/observability.md
issues: [87, 24, 26]
pr: 88
---

# Reconcile the December 28–29 hosted preview evidence

## Scope

Update the public release evidence, README, and active release plans from the
December 28–29 receipts. Document the conditional Railway Free transition and
how to roll back a release after credential rotation. Production acceptance
requires a separate verification on the accepted deployment.

## Implements

- Architecture records the verified voice and text lifecycle and the deployment
  boundaries for the separate services.
- Observability records dated, source-pinned operational evidence and keeps
  secrets and conversation contents out of reports.

## Approach

1. Match the physical playback, Grafana Free, and failed hosted latency receipts
   to their original dates, revisions, and linked issues.
2. Update current release references and revise the Trial runbook with Railway's
   documented Free transition and rollback behavior.
3. Verify the document links, scope, and formatting before review.

## Validation

- [x] The dated evidence records the physical retest, Grafana Free check, and
      later hosted timeout with their observed scope.
- [x] Release references agree with the dated evidence and the remaining
      production gates stay open.
- [x] The runbook links the documented plan transition and uses current secret
      references for rollback after rotation.
- [x] Markdown formatting and internal links pass.

## Risks / unknowns

- The physical retest and the failed hosted diagnostic used different backend
  revisions. Preserve both receipts and their limits.
- The documented allowance and dated Trial balance leave recurring Free
  qualification to the accepted deployment.

## Notes

The dated evidence and runbook links passed local verification. An isolated
browser followed the README links through the new receipts and the Railway
Free transition. The pull request records final independent review and CI.

## Follow-ups

- [#24](https://github.com/justin212407/Conversations/issues/24) retains the
  accepted deployment's security and operations checks.
- [#26](https://github.com/justin212407/Conversations/issues/26) retains
  recurring Free qualification and final cutover.
