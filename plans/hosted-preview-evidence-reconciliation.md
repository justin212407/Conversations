---
status: in-progress
depends:
  [authenticated-diagnostics, managed-datastore-profile, preview-packaging]
specs:
  - specs/architecture.md
  - specs/behaviors/observability.md
  - specs/behaviors/managed-datastore-profile.md
issues: [15, 24, 26]
---

# Plan: Reconcile hosted preview evidence and remaining release gates

## Scope

Publish a source-pinned account of the completed cardless hosted preview, its
operational procedures, and the remaining release requirements. Refresh the
hosting research and project entrypoint after PRs #71–#74. This documentation
work does not change runtime behavior, authorize paid infrastructure, resume the
paused preview, or complete production acceptance.

## Implements

- Architecture: distinguish implemented behavior, dated verification, and planned
  deployment work; preserve independent services and untouched Convex data.
- Observability: record the actual deployed security, diagnostic privacy,
  collector outage, and restart receipts without converting partial voice
  evidence into completed application acceptance.
- Managed datastore profile: document the adopted TLS, migration privilege,
  isolated restore, and explicit snapshot-loss boundaries.

## Approach

1. Audit current GitHub issues, main, Anti Gravity handover, and the original
   redacted operator receipts. Match each claim to its date and source scope.
2. Publish a repository receipt and an operator runbook containing public
   configuration contracts and secret names, never credentials or private paths.
3. Refresh the research draft, README, and unfinished release plans to remove
   resolved blockers while retaining hosting and live voice acceptance gates.
4. Verify document consistency, formatting and links; obtain independent
   specification/standards and free-model review before publishing the update.
5. Keep #24, #26, and #15 open. Keep the hosting draft blocked while the accepted
   permanent no-payment hosting route remains unverified.

## Validation

- [ ] Preview evidence distinguishes the December 15 rehearsal from December 16
      fixes and pause, with source revisions and public media references.
- [ ] Voice evidence explicitly records failed transcription, zero output audio,
      and missing playback acknowledgement; successful deployed durable voice
      and the owner's physical microphone/hearing check remain pending.
- [ ] Hosting research records the measured recurring-Free shortfall and labels
      the paused preview and old quota observations by date.
- [ ] Runbook covers migration-first admission, service-specific secret scopes,
      private/public ports, bounded resume/pause, rollback and isolated restore.
- [ ] README and unfinished plans link current evidence without reopening frozen
      completed plans or claiming production completion.
- [ ] Formatting, source/receipt checks, independent reviews, free-model review,
      and current PR metadata pass; media remains embedded and honestly labelled.

## Risks / unknowns

- Historical receipts do not prove current uptime, plan entitlement, or quota.
- Railway's measured continuous-service cost exceeds its recurring Free credit;
  another hosting route or a reviewed architecture/availability change is needed.
- The historical hosted voice probe failed, and retry behavior must be inspected
  separately before any runtime recovery change is proposed.

## Notes

Baseline main: `42eb50b5fa0d803c1fac99652089f6c01f58afd6` (PR #74).
Existing research draft: PR #63. No application or provider mutation is part of
this reconciliation.

## Follow-ups

Tracked as #26 sustainable zero-payment deployment and completed live voice
acceptance, #24 final deployed security/operations, then #15 epic closure.
