---
status: done
pr: 53
depends: [gemini-voice-acceptance]
specs:
  - specs/behaviors/database-transactions.md
  - specs/behaviors/conversation-lifecycle.md
  - specs/api/gemini-voice-storage.md
issues: [52]
---

# Plan: Recover pooled transaction ownership after failed BEGIN

## Scope

Fix the shared store's checked-out-client leak when transaction start fails. Preserve the existing Drizzle schema/types, domain mutations and public contracts; introduce no new dependency or provider behavior. This stage starts only after reviewed PR #51 merged to main at `6a6c387c4f89679a0138d5e8a192c7f7e6f92d68` and #40 closed.

## Implements

[Application database transaction ownership](../specs/behaviors/database-transactions.md), with actual post-failure availability and honest transaction outcomes before #25/Slice 1 fault-recovery completion.

## Approach

1. Retain the private real-store/fresh-database reproduction as a red signal: acknowledge server BEGIN with an injected failure, observe a stranded max-one pool client and a following query that cannot acquire. Add meaningful repository regressions at that same seam before changing behavior.
2. Put client acquisition, BEGIN, callback, commit/rollback and exactly-once release/discard under one application owner. Preserve the original primary failure, nested work and existing locks/outbox/receipt behavior; avoid dependency/global monkey patches and callback retries.
3. Test each control/callback/cleanup failure and subsequent acquisition/readiness, then run appropriate database/API/service/browser/security checks with exact source and platform boundaries. Use separate task fixtures, never the owner live database.
4. Obtain independent source reviews plus an actual separate free-model verdict. The parent publishes a concrete PR with embedded screenshots/full-flow screencast and records every increment in the central ignored journal; no journal or owner configuration is committed/copied.
5. Perform a normal reviewed merge under the standing hosted-CI billing-lock waiver only after current annotations are inspected. Reconcile #52 and #25, then continue remaining #24/#25 work; deployment remains #26.

## Validation

- [x] A repository regression is observed red before the correction and green afterward at the actual store/pool boundary, with a following query succeeding and no abandoned transaction/client.
- [x] BEGIN, callback, commit and rollback failures preserve the primary failure, release/discard exactly once, never rerun mutations and retain healthy reuse/nested behavior.
- [x] Appropriate database/API/service/browser checks and fixed-error/privacy contracts pass with unchanged schema/domain/dependencies and source/platform evidence stated accurately.
- [ ] Independent Spec/Standards and actual separate-model review approve the source; PR media/local-only records and normal merge/issue reconciliation are verified.

## Risks / unknowns

A commit acknowledgement can fail after PostgreSQL committed. Neither automatic callback retry nor claimed rollback is safe. A rollback failure must not return an uncertain client for reuse. Pool teardown tests must clean only their own fixtures. No outcome from forced local API recovery is presented as a permanent fix or graceful join.

## Notes

The installed Drizzle helper awaited BEGIN before its try/finally client-release block. During voice closeout, five clients were idle in transaction at BEGIN and the API returned 503 while PostgreSQL and the worker stayed healthy. A private deterministic actual-store reproduction takes under a second and proves the ownership bug with pool total=1/idle=0 and failed subsequent acquisition. It does not identify the original historical trigger. Task-owned API recovery preserved all completed voice history. #40 is already complete; this is the separate shared-store defect tracked in #52, required before broader #25/Slice 1 fault-recovery acceptance.

Implementation verification on 2026-12-06 used the task-owned PostgreSQL/Redis fixtures at ports 55445/56445 and fresh UUID databases only. Before behavior edits, the repository's actual-store lost-BEGIN-ack regression rejected the following SELECT with acquisition timeout (0.48-second runner); the expanded pre-fix lifecycle suite had six failures. The corrected lifecycle suite passes all 14 cases, including rollback rejection/lost acknowledgement, uncertain commit before/after delivery with successful/failed cleanup, arbitrary primary thrown values, PostgreSQL answering COMMIT with ROLLBACK, one-lease savepoint recovery, poisoned nested controls, transaction options, healthy reuse and acquisition failure. Each recovery checks next acquisition, schema readiness, release counts and absence of abandoned transactions. Store commit cases check conversation/outbox counts against zero or one actual committed mutation.

The application-owned typed database subclass handles transaction controls and lease release; the existing schema, public component constructor types, account/conversation locks and domain mutation code are preserved. No dependency/prototype patch, migration or callback retry is used. Its nested transaction subclass shares the lease and preserves the callback failure when savepoint rollback also fails.

Own frozen dependencies installed successfully offline with Node 22.23.5 / pnpm 10.4.1 and scripts disabled. The initial spec-format attempt before installation failed resolving the Tailwind Prettier plugin; the corrected post-install format/check passes for the spec, plan and changed source/tests. Local service build/typecheck/lint and all service test packages pass (Node runner totals: shared 7, database 37, runtime 105, realtime 18, worker 12, provider 85, API 77). Process smoke passes API/worker/realtime readiness, queue execution, signed socket/checkpoint recovery, dependency/schema failure recovery and clean shutdown. Smoke requires explicit task `REDIS_URL` as well as test fixture overrides; its first run using only `TEST_REDIS_URL` timed out before that correction. These are local macOS source/process checks, without browser/physical-audio/live-provider/deployment/hosted-CI claims. Independent review, PR media, current billing-waiver inspection and merge reconciliation remain pending with the parent.

Independent spec review found a configuration compatibility regression in the initial owner: Drizzle accepts empty or all-undefined transaction options, but issuing an optionless `SET TRANSACTION` rejected them before the callback. A real PostgreSQL comparison confirmed the difference, and a repository regression was observed red with SQLSTATE 42601 for both option shapes. The correction skips configuration only when no effective option exists, retaining explicit `deferrable: false`. Its regression sets the session default to deferrable and verifies `on`, `on`, `off` for empty, all-undefined and explicit-false options, so dropping false cannot silently pass. The corrected focused suite passes 15 cases, the complete database suite passes 38, and service build/typecheck/lint plus process smoke pass again against the isolated task fixtures. The complete service test run also passes again (shared 7, database 38, runtime 105, realtime 18, worker 12, provider 85, API 77; 342 total Node runner tests).

Final functional source `65990919e68e00d0425cc8049ee4c58d985aa6c8` independently passes the parent's 15 actual-pool lifecycle cases on a separate fresh PostgreSQL fixture. Exact-source Linux image `sha256:061287c001115c6ea3fb27e0800a7db6b5b8c481f52c0700675f9f2fff3c0a79` passes all 12 browser integration cases; its task operator is stopped. Frozen lock and dependency/schema/public-contract boundaries are unchanged. Independent Spec and Standards reviews report zero remaining findings. Actual separate Command Code `stealth/glyph-cluster:free` returns APPROVE for that source, with matching model request start/end, terminal success/end_turn and zero tool events. Its earlier nested-configuration objection was withdrawn after checking the installed Drizzle declarations/runtime: nested transactions never exposed the top-level configuration parameter. The earlier empty top-level configuration finding was a real regression and was corrected before publication.

PR #53 embeds the new-source full-flow screencast and failure/recovery screenshots directly in its description and first comment. The fixture injects one real PostgreSQL BEGIN acknowledgement failure, verifies no creation committed, explicitly reconciles the list, then creates successfully and completes text, repeated voice, Stop, reload/list/reopen, exact completed-context resume and text afterward. All 10 rows complete and input tracks end. Identity/provider/audio/output are synthetic; actual UI/API/WebSocket/PostgreSQL are used. This does not establish new physical audio, Google, Clerk sign-in or deployment acceptance. Remote rendered video/images were read back before exact temporary media removal. The central local journal remains ignored and private.

This final documentation commit changes no functional source. Local engineering validation is complete; the last release checkbox stays unchecked because exact-final-head reviews, actual current billing-lock annotations, normal merge, issue closure and main runtime reconciliation remain parent-owned gates. The owner waived billing-locked unexecuted hosted CI, not tests or review. #52 must not close before the actual normal merge. #24/#25 retain their own unfinished criteria and #26 deployment remains deferred.

## Follow-ups

- Issue [#25](https://github.com/justin212407/Conversations/issues/25) — include the verified transaction-failure/recovery case in combined lifecycle reconciliation.
- Issue [#26](https://github.com/justin212407/Conversations/issues/26) — retain deferred deployment/cutover evidence; local fault tests do not establish production readiness.
