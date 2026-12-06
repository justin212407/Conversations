---
status: in-progress
depends:
  [
    gemini-live,
    observability-voice-completion,
    database-transaction-ownership,
    lifecycle-evidence-reconciliation,
  ]
specs:
  - specs/behaviors/service-regression.md
  - specs/behaviors/conversation-lifecycle.md
issues: [25]
---

# Plan: Verify the complete Gemini voice and text lifecycle

## Scope

Reconcile #25's remaining Gemini provider-event, voice failure/recovery and combined lifecycle acceptance against the completed merged implementation at main `8e3db3df8f59b11887a20fb226d2a087e7ff49ce`. #40 and #52 are complete, and #24's bounded local diagnostics PR #44 is merged; #24 remains open only for production acceptance under #26. The voice infrastructure changed from Vapi (WAPI/WAP in earlier notes) to Gemini Live under #40. Superseded Vapi #23/PR #35 are historical; no callback/snapshot/final-report guarantee is inherited.

The original planning-only draft now audits the existing implementation and source-pinned receipts before adding any coverage. Prefer a documentation/evidence reconciliation when the requirements are already tested; report a real gap before proposing runtime changes. Keep the merged text/browser/service verification and PR #42's evidence reconciliation intact, including the checked standalone text E2E criterion. Do not present historical verification as a new runtime execution.

## Implements

The service-regression and conversation-lifecycle specifications' owned, ordered, durable voice/text behavior and honest automated-versus-live evidence boundaries. Preserve the [existing evidence matrix](../docs/lifecycle-evidence.md), including synthetic signed-session automation versus separately recorded actual Clerk acceptance.

## Approach

1. The original #40 application/merge gate and subsequent #52 recovery prerequisite are cleared. PR #44 local diagnostics is also merged. Keep PR #45 draft until its own original eight criteria, current verification and independent review are reconciled; do not inherit completion from a provider probe.
2. After #40, update this worktree from main and audit the real implementation/tests before adding coverage. Complete remaining domain/provider-event translation, transcript identity/deduplication, ownership, cross-mode races and stable outbox/history checks where missing.
3. Verify voice-specific expired/unauthorized/cross-account access, quota/provider failure, repeated turns, interruption, late events, disconnect/restart and contextual recovery. Reuse the existing deterministic service/browser boundaries without production authentication bypasses.
4. Record separate actual application microphone/audio, PostgreSQL durable transcripts, reload/reopen/new-session context and text-after-denial/failure evidence. Neither synthetic fixtures nor the private provider probe substitute for these checks.
5. Reconcile the full voice/text lifecycle, current source/checks and actual hosted-CI state. Coordinate final deployment/release evidence with #26; keep unavailable checks explicit. Independent review and the central ignored journal remain required before issue/parent completion.

## Validation

- [x] #40 implementation is merged to main and its required acceptance is verified; the explicit draft/merge block can be removed.
- [x] Remaining Gemini provider-event, ownership, transition and stable transcript deduplication criteria are verified against actual implementation.
- [x] Voice failure, access, interruption, late delivery, restart and contextual recovery coverage passes.
- [x] Separate real application microphone/audio and PostgreSQL reload/reopen/context smoke is recorded.
- [ ] Complete voice/text evidence, review and hosted execution status support the original #25 acceptance; unmet deployed requirements remain visible under #26.

## Risks / unknowns

Native input transcription ordering and finality require #40's accepted contract; fixtures cannot manufacture provider guarantees. The layered deterministic text sign-in boundary does not automate Clerk-hosted login UI. No missing credential or quota authorizes a paid fallback or auth bypass. Hosted execution remains billing-blocked under the existing local-check waiver, not passed.

## Notes

The owner explicitly requested this blocked successor draft/worktree after PR #42. All completed predecessor plans and already verified text acceptance remain unchanged. No product code, tests, dependencies, environment or provider/account configuration are changed by this planning draft.

Execution begins only after reviewed PR #44 merged to main. Original #25 criteria are the source of truth: CI configuration, isolated dependencies/migrations, dependency scanning, domain/provider-event/deduplication, API/database/queue/realtime failure recovery, deterministic text E2E, access/failure/reconnect cases, and recorded automated-plus-separate live voice evidence. Existing real Clerk/Google text acceptance, actual owner microphone/Stop/reload/reopen/context acceptance and subsequent source-pinned durable-state verification remain distinct from synthetic fixtures and are not rerun or relabeled without evidence. No new live inference, credentials, physical recording or owner browser access is required for this reconciliation.

Run the appropriate current-source combined container/browser/harness/privacy/audit gates, preserving actual platform/source pins, any inherited failures/warnings and the existing hosted billing-lock waiver. Do not weaken assertions or introduce provider/auth bypasses to manufacture a complete matrix. The parent owns isolated operators, refreshed PR media, actual separate-model review, final-head CI annotation inspection, normal merge and issue/epic checkbox reconciliation. Completed predecessor plans remain frozen; deployment/cutover and production security remain #26 and #24 respectively.

The initial audit finds one real clean-runner configuration gap: the foundation job invokes the expanded real-browser integration glob without a browser installation step; the installer exists only in the later dependent frontend job. Correct this bounded prerequisite under the newly explicit per-job browser rule before considering CI/combined acceptance complete. Preserve both jobs' independent requirements and the exact repository Playwright version; introduce no new dependency, cloud credential or production browser override. Verify an actual empty owned browser cache fails before installation, then the pinned browser/system installation and native launch succeed, stating the Linux image/OS boundary precisely. Do not substitute a text-regex test for that bootstrap proof or claim hosted execution under the billing waiver.

The original eight #25 requirements are now mapped individually in `docs/lifecycle-evidence.md`, preserving already checked text/CI/component acceptance and distinguishing native provider protocol tests, durable domain identity/outbox tests, actual service/browser composition, layered real Clerk/Google text acceptance and separately recorded physical voice smoke. Source inspection found the remaining voice transition/deduplication/access/failure/recovery clauses already covered by merged #40/#52/#24 tests. The application/test/dependency diff from functional `6dfd15a64b8dc1ffbd20115d0c5c0c5f8164c107` to main `8e3db3df8f59b11887a20fb226d2a087e7ff49ce` is empty across `apps`, `packages`, `scripts`, lock and root package configuration. Recorded 100 API / 29 focused / 265 other package results and 12 Linux browser integrations retain their exact source/platform boundaries. The owner physical report and four-message/two-session PostgreSQL verification remain at PR #51's accepted source; no new sign-in, microphone, provider hearing or inference is claimed.

The parent accepted the discovered CI prerequisite defect and committed the declarative per-job browser rule first at `4dcf689a9fc4d7f615b59042e1adcf75b05df98a`. The workflow adds the repository-pinned Chromium/system installation immediately before foundation's first real browser integration command and pins foundation to explicit `ubuntu-24.04`, matching frontend's supported browser runner. The dependency-only job retains `ubuntu-latest`. Frontend retains its independent installer and dependency on foundation; no existing gate, timeout, credential rule or dependency was removed. Structured YAML inspection verifies installer ordering and explicit runner pins in both browser jobs, plus equality of every other workflow field/step. There was no existing repository workflow-configuration test seam, so no mirror-regex test or new parser dependency was added. The parent's actual empty-owned-browser-cache red/install/native-launch/integration proof and combined Linux/container/browser/harness/collector receipts remain pending; static inspection is not a clean hosted-run claim.

This worktree installed its own frozen dependencies offline with Node 22.23.5 / pnpm 10.4.1 and lifecycle scripts disabled, without copying another checkout's dependencies or environment. The actual whole-workspace `pnpm dependencies:audit` passes on 2026-12-06 with zero high/critical findings, retaining 34 moderate / 5 low findings and all 39 advisory records, including legacy importers. No suppression or automatic dependency fix was applied. Scoped formatting, local-link and workflow-order checks pass. Current PR-head billing annotations, fresh combined execution pins, independent review/free-model approval, media and normal PR #45 merge remain parent-owned and required before issue closure. Plan status stays `in-progress` with no PR closeout field, and #24/#26 production acceptance remains open.

## Follow-ups

- Issue [#26](https://github.com/justin212407/Conversations/issues/26) — final deployed combined-flow, cutover and release evidence after feature verification.
