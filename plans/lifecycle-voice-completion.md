---
status: done
pr: 45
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

The original planning-only draft audited the existing implementation and source-pinned receipts before adding coverage. The delivered work reconciles existing tests/evidence and corrects the demonstrated per-job CI browser prerequisite gap; it introduces no product runtime change. Keep the merged text/browser/service verification and PR #42's evidence reconciliation intact, including the checked standalone text E2E criterion. Do not present historical verification as a new runtime execution.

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

The owner requested this successor draft after PR #42. Execution began after #40/#52 and PR #44's bounded local diagnostics merged, with main baseline `8e3db3df8f59b11887a20fb226d2a087e7ff49ce`. All eight original #25 criteria are mapped in [the evidence matrix](../docs/lifecycle-evidence.md), preserving already checked text/CI/component acceptance. Existing real Clerk/Google text acceptance and owner physical microphone/Stop/reload/reopen/context observations remain separate from synthetic automation. The physical four-message/two-session PostgreSQL record stays at PR #51's accepted source; no new physical recording, sign-in or live inference was run or needed for this reconciliation. Application/test/dependency source from functional `6dfd15a64b8dc1ffbd20115d0c5c0c5f8164c107` is equivalent through merged main and workflow/documentation pin `a1fcfa8fa10d4a9683f4c5e78b28069ccd686a6c` across `apps`, `packages`, `scripts`, lock and root package configuration.

The audit found one real CI defect: foundation launched the expanded browser integration glob before installing its browser; frontend's later installer could not provision a separate runner. Declarative per-job prerequisite rule `4dcf689a9fc4d7f615b59042e1adcf75b05df98a` preceded the correction. Foundation now installs the repository-pinned Chromium/system prerequisites immediately before `test:integration` and targets explicit `ubuntu-24.04`, matching frontend; the dependency-only runner stays unchanged. Structured YAML inspection confirms both browser jobs' order/runner pins and preservation of all other gates. No new dependency or mirror-regex test was introduced. Actual empty owned cache failed with `missingPinnedBrowser`, the exact pinned installer completed, native browser launch/owned exit passed, and 12 integrations passed. This bootstrap ran on a prepared Debian image, not an entirely clean Ubuntu/GitHub host.

Fresh combined execution used immutable image `sha256:17e07fbf29c6d62c51fee8eaa669b4395cbc0025636f92a09a64cb647612410e`, Debian GNU/Linux 12 bookworm / Linux ARM64 / Node 22.23.5 / pnpm 10.4.1, with no owner provider/auth keys. The complete service invocation passed 365 cases (7/38/105/18/12/85/100), harness 50, legacy Vitest 7 plus Node 2, process smoke, web 44/types/lint/build, and fresh-cache integrations 12. Service/container, all three DNS shutdown cases and the full workspace gate passed their domain, privacy, collector, context, replay, natural-exit and cleanup assertions. The complete browser ownership/fault gate passed 11/11 with no skips in 361.36 seconds, including four actual browser fault injections and fixture-preparation/sentinel checks. The operator is stopped. Initial OpenSSL absence (100 runtime passes / 5 ENOENT failures) and the first browser-cache mismatch (7 passes / 4 failures before intended injection) remain historical receipts; owned-operator prerequisite installation corrected them without product or assertion changes. The evidence matrix records exact outcome counts and platform limits.

This worktree installed its own frozen dependencies offline without copied environment or dependencies. Its actual 2026-12-06 whole-workspace audit passed zero high/critical findings while retaining 34 moderate / 5 low and all 39 advisory records, including legacy importers. Scoped format, local-link, whitespace and structured workflow checks pass. Parent full-flow UI media at `a1fcfa8` verified ten completed rows, exact six-entry prior context, fresh reload/list/reopen, ended tracks and text after voice using actual UI/API/WebSocket/PostgreSQL with synthetic identity/audio/provider/output. One video and two inspected screenshots are embedded in PR #45's description; rendered remote readback and the follow-up comment are recorded. No new live sign-in or physical-hearing claim follows from this media.

Draft-head hosted run `47685536702` has actual account-billing-lock annotations: foundation job `146196100807` and dependencies job `146196101278` executed zero steps; frontend `146196113647` was skipped with zero steps. The existing owner local-check waiver applies, never a hosted pass or removed gate. Earlier review identified only stale pending prose in this plan; this documentation closeout corrects that record and marks the completed engineering/evidence work `done` with PR #45. The final validation checkbox remains unchecked because exact-closeout-head independent/free-model review, renewed CI annotation inspection, normal merge and issue/epic reconciliation are still parent-owned release gates. No exact-final-head approval or #25 closure is claimed here. Production diagnostics/security, deployed HTTPS/WSS, proxy/private-network/secret handling and cutover remain explicitly deferred under #24/#26. Completed predecessor plans and the ignored central journal are unchanged.

## Follow-ups

- Issue [#26](https://github.com/justin212407/Conversations/issues/26) — final deployed combined-flow, cutover and release evidence after feature verification.
