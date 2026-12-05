---
status: done
pr: 44
depends:
  [gemini-live, database-transaction-ownership, production-transport-validation]
specs:
  - specs/behaviors/observability.md
  - specs/architecture.md
issues: [24]
---

# Plan: Complete Gemini voice observability and security evidence

## Scope

Complete the remaining local Gemini diagnostics and investigation evidence under #24 after the merged foundations, frontend privacy and transport hardening. #40 and #52 are completed on main; PR #54 reconciles their aggregate record. The voice infrastructure has changed from Vapi (also called WAPI/WAP in earlier notes) to Gemini Live under #40. Historical Vapi #23 and unmerged PR #35 are superseded; their callback and final-report contracts are not the Gemini design.

The original planning-only draft now proceeds to source audit, narrow missing instrumentation and credential-free verification. Production validation is explicitly deferred by the owner to #26; keep its existing checkbox unchecked and #24 open until actual deployment evidence exists. Existing merged PRs #33, #37, #39 and #43 remain completed. Do not repeat their implementation or uncheck verified issue criteria.

## Implements

The observability specification's safe correlated diagnostics and security rules for the implemented Gemini voice path. Actual production HTTPS/WSS, proxy/private-network and secret-store evidence remains necessary for #24 closure and must be collected with deployment work under #26.

## Approach

1. The original #40 merge/acceptance gate is cleared by PR #51/#40 closure, and the separate #52 transaction fix is merged in PR #53. PR #54 closes the aggregate plan at main `82b04af535a938d5f49cf96963446d7f966aa776`. Keep PR #44 draft until its own exact-source local implementation/evidence and reviews are complete; no auto-merge.
2. After the gate clears, bring this worktree up to date with main and audit the actual Gemini admission, provider connection, transcript ingestion, interruption, ending and recovery paths. Extend the existing allowlisted logs, trace stages and bounded metrics where coverage is missing; do not invent provider callbacks or log transcript/audio/credential/handle/URL/raw-error payloads.
3. Verify representative failure correlation, quota/provider failure, privacy and bounded resource cleanup against the implemented provider adapter. Instrumentation must not duplicate generation or alter durable conversation state.
4. Coordinate actual production transport, secrets and operational evidence with #26. A local configuration test does not establish deployed security. Keep all unmet issue acceptance unchecked until verified.
5. Record exact source, checks and independent review evidence; update the central ignored journal after each small change. Re-evaluate every original #24 criterion before issue closure and parent reconciliation.

## Validation

- [x] #40 implementation is merged to main and its required acceptance is verified; the explicit draft/merge block can be removed.
- [x] Actual Gemini voice paths have safe correlated diagnostics and bounded useful metrics without sensitive payloads.
- [x] Representative failures, privacy, cleanup and instrumentation noninterference pass appropriate checks.
- [ ] Actual production HTTPS/WSS, proxy/private-network, secret handling and runbook evidence is recorded with #26.
- [ ] The exact completed feature passes review and required checks; #24 acceptance and epic tracking are reconciled without premature completion.

## Risks / unknowns

Gemini voice and detailed event/finality contracts are now merged and physically accepted. Preserve that implementation and completed history; audit causal relationships rather than relying only on independent span/count existence. Removing this merge gate later does not waive production acceptance or the owner's review requirements. Hosted CI remains subject to the existing documented local-verification exception, never a fabricated hosted pass.

## Notes

The owner explicitly requested this separate blocked draft and worktree after PR #43. This is a new remaining-work plan; completed predecessor plans remain frozen. No runtime, dependency, environment, credential, provider-resource or conversation-flow change is made by opening it.

Implementation starts from the merged main voice/pool foundation. Add failing-before/passing-after actual-service trace/identity/noninterference/privacy coverage for demonstrated gaps; use private validated correlation and existing optional event correlation rather than changing schema/public capabilities. Inspect existing logs/spans before adding more. Root owns PR media, local records, independent reviews, exact-head CI waiver inspection and normal merge. No new inference, credentials, physical recording or deployment is needed for this stage. Production acceptance remains unchecked under #26 and is not a prerequisite for implementing or merging this bounded local engineering work, as explicitly deferred by the owner.

The initial actual-HTTP audio-ticket/voice-WebSocket/PostgreSQL/Redis check was observed red before instrumentation: the ticket HTTP span continued its valid incoming trace, while the Live provider span had an unrelated trace ID (1.13-second runner). Private grants previously carried no diagnostic context, voice mutation events omitted optional correlation, and socket work had no active request context. Existing independent stage/count assertions did not establish causality. An intermediate assertion incorrectly inspected the relay's outgoing publication carrier as if it were the stored mutation carrier; its failed receipt is retained as a test-stage mismatch, not another production defect. The final test distinguishes the stored outbox, published Redis event and gateway-delivered frame explicitly.

Implementation carries only validated private request/trace context through grant redemption, with old/malformed optional context preserving existing ticket checks. Private context excludes tracestate and requires server-request UUID syntax. Optional typed ledger arguments thread that context into the existing versioned event correlation; schema, identity aliases, public DTOs, locks, finality and provider execution remain unchanged. Bounded activity/playback/settlement stages join the existing provider/transcription/finalization stages. Recognized voice failures override generic diagnostic classification; unknown dependency/domain errors retain their existing categories, primary thrown values and one work execution. Intentional pending-ASR AbortError cancellation is recorded as interruption. Settlement recovery starts a fresh diagnostic root with stable resource identities. Event publication and real gateway delivery select only existing applicable event/message/operation IDs.

Credential-free local verification uses actual signed authentication, an HTTP audio-ticket request, both real WebSocket paths, PostgreSQL and Redis with a synthetic provider and in-memory OpenTelemetry exporter. The focused file passes 24 Node runner tests (six top-level tests plus their nested cases), covering success and failed/interrupted mutation-to-publication-to-delivery parent IDs, canonical event/message identity, provider/ASR counts, exact terminal message/outbox state, completed-user preservation, zero API/realtime gauges, old/malformed grants and canary exclusion. Enabled tracing, sampling disabled, throwing log streams and synchronously throwing exporters preserve domain outcomes and bounded cleanup. The test helper owns gateway/listener/socket cleanup before awaiting startup.

Own frozen dependencies installed offline with pnpm 10.4.1, Node 22.23.5 and lifecycle scripts disabled. Service build/typecheck/lint, process smoke and formatting pass. Aggregate lint retains only three pre-existing shared-test warnings; changed API source/tests lint cleanly. The complete service invocation passed shared 7, database 38, runtime 105, realtime 18, worker 12 and provider 85 tests, then exposed one API test spy reading its request UUID from the final argument after optional metadata was added. Updating that spy to the unchanged fixed request-ID position preserved the same fencing assertions; the complete API rerun passes 95/95. Thus 360 service-package checks pass across those runs, with the original failed aggregate receipt preserved. The runbook records exact stage/carrier semantics and local reproduction. These are local macOS source/service checks, without new voice collector-ingestion, browser, live-provider, physical-audio, hosted-CI or deployment claims. Independent final-source reviews, PR media and merge reconciliation remain with the parent; actual production acceptance stays unchecked under #26.

Review of the initial functional commit `a917c9b` found a P2 diagnostic classification defect in the serial playback-control failure path: the existing product mapping to `provider_error` was copied into the activity diagnostic, even though the playback diagnostic correctly reported a dependency failure or conflict. Two actual HTTP-ticket/WebSocket/store/PostgreSQL acknowledgement regressions were observed red before the correction (0.85-second runner): playback reported `dependency_unavailable` / `conflict`, while activity incorrectly reported `provider_error`. All domain, execution-count, outbox, cleanup and privacy assertions passed before the diagnostic mismatch. The parent corrected only the independent diagnostic classification before the unchanged product failure mapping, and extracted the duplicated canceled-AbortError predicate shared by the two classifiers. The corrected API build and acknowledgement regression pass; final focused voice-events passes 27/27 (seven top-level tests plus nested cases), and the complete API suite passes 98/98. The new scenarios assert consistent span/log/metric categories while preserving the completed user, failed assistant/session/operation with the original product failure code, one acknowledgement/provider/ASR execution, one terminal message event each, zero retained connection gauge and no private-error/capability canaries. These corrected-source results supersede the earlier 24/95 counts for `a917c9b`; the other 265 package checks and prior runtime/build/smoke evidence remain separately recorded without an unnecessary blanket rerun. Source review, media and deployment acceptance remain pending with the parent.

Final functional source `828b0cd6a27b8b5be591fa1f759ff0bfe1d12536` passes the corrected 98 API and 27 focused cases; the other 265 package checks retain their separately recorded unchanged-source receipts, totaling 363 passing service-package checks across those runs. Parent API build/types/strict changed-file lint/format pass. Independent Spec and Standards re-reviews report zero remaining findings after the serial-failure correction and predicate extraction.

The exact-source Linux image `sha256:730421cbbe320382d65082c1509c3a6ac35d17f572e6181125cc5142d41c7d9a` passes all 12 browser integration cases with the unchanged frozen lock and no owner credentials; its task operator is stopped. Parent recordings independently execute the 27 backend cases and the full rendered product flow: create/text, repeated voice, Stop, reload/list/reopen, exact six-entry completed context on resume, and text afterward. Ten rows complete and input tracks end. Identity, provider, audio and output sink are synthetic; UI/API/WebSocket/PostgreSQL are actual. Screenshots were inspected. No physical recording, live inference, new sign-in or production collector-ingestion claim follows from that media.

This closeout changes documentation only after the functional pin. Local engineering is complete; the last release checkbox remains unchecked while final-head reviews, actual separate free-model approval, current hosted billing annotations, media upload/readback and normal merge/issue reconciliation remain parent-owned gates. The production checkbox remains unchecked under explicitly deferred #26, and #24 must stay open for that original scope even after this local PR merges. No completed predecessor plan is edited, and the ignored central local journal is never committed or copied.

## Follow-ups

- Issue [#26](https://github.com/justin212407/Conversations/issues/26) — coordinate production transport/security and final deployed operational evidence after feature readiness.
