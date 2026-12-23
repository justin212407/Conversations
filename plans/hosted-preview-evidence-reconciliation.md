---
status: done
depends:
  [authenticated-diagnostics, managed-datastore-profile, preview-packaging]
specs:
  - specs/architecture.md
  - specs/behaviors/observability.md
  - specs/behaviors/managed-datastore-profile.md
issues: [15, 24, 26]
pr: 63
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
   Document free naming options and their human/DNS requirements; retain the
   product name Conversations and do not migrate the working auth issuer.
4. Verify document consistency, formatting and links; obtain independent
   specification/standards and free-model review before publishing the update.
5. Publish the dated preview evidence and operator runbook. Keep the accepted
   deployment and its verification tracked in #77, #24, #26 and #15.

## Validation

- [x] Preview evidence distinguishes the December 15 rehearsal from December 16
      fixes and pause, with source revisions and public media references.
- [x] Voice evidence records the earlier transcription failure, the interrupted
      assistant rows in the owner test, and the completed generated speech, Stop,
      context and text results after the fixes. The physical retest of saved
      completion remains open.
- [x] Hosting research records measured usage, corrected current Free terms and actual entitlement uncertainty and labels
      the paused preview and old quota observations by date.
- [x] Runbook covers migration-first admission, service-specific secret scopes,
      private/public ports, bounded resume/pause, rollback and isolated restore.
- [x] README and unfinished plans link current evidence without reopening frozen
      completed plans or claiming production completion.
- [x] Free-name research distinguishes provider/community subdomains from owned
      registrable domains, with approval/DNS limitations and no assumed signup.
- [ ] Formatting, source/receipt checks, independent reviews, free-model review,
      and current PR metadata pass; media remains embedded and honestly labelled.

## Risks / unknowns

- Historical receipts do not prove current uptime, plan entitlement, or quota.
- Railway's documented $5 allowance leaves only about $0.30 headroom against
  the $4.70 forecast. Actual Free activation, sustained usage/cap behavior and
  Free-region latency/private networking remain unverified.
- The reviewed Stop fix completed the generated-input flow. Intermittent hosted
  provider setup and readiness still require classification in #77.

## Notes

Baseline main: `42eb50b5fa0d803c1fac99652089f6c01f58afd6` (PR #74).
Existing research draft: PR #63. No application or provider mutation is part of
this reconciliation.

The December 21 documentation pass established the source and link checks.
Final-head review and CI evidence are recorded in the PR body. The original
December 16 media remain linked to their dated text and authorization-entry scope.

Validation wording amended December 21 before closeout: the original plan assumed
a current $1 recurring allowance. The December 21 primary-source recheck of the
[Free plan](https://docs.railway.com/pricing/free-plan) and
[December 4 changelog](https://railway.com/changelog/2026-12-04-free-plan-5-dollars)
corrects that assumption to $5 recurring credit. The measured $4.70 forecast
remains evidence with narrow headroom; actual project entitlement, sustained
usage and Free-region/private-network behavior require verification. This correction does not
claim the hosting gate is passed.

December 22 brought the merged Stop recovery fix from PR #78, the successful
generated-input hosted receipt and the current Grafana boost observation. The
README and the release deployment, cutover and production-observability plans
now reflect that scope. The documentation still records the remaining release
gates. The public recordings remain in their originating pull requests.

December 23 added the owner test and merged playback settlement fix in PR #79.
The dated receipts record verified hearing, the earlier interruption, and the
successful generated-input regression on the fixed backend. The owner rerun,
intermittent provider readiness and recurring hosting stay with release tracking.

## Follow-ups

- #77 tracks the physical playback settlement retest and intermittent readiness.
- [Release deployment](release-deployment.md) owns recurring Free capacity,
  private-network reachability and release acceptance for #26.
- [Production observability](release-production-observability.md) owns the final
  security and operational evidence for #24 and the release closeout in #15.
