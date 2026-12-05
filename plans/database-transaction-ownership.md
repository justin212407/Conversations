---
status: in-progress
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

- [ ] A repository regression is observed red before the correction and green afterward at the actual store/pool boundary, with a following query succeeding and no abandoned transaction/client.
- [ ] BEGIN, callback, commit and rollback failures preserve the primary failure, release/discard exactly once, never rerun mutations and retain healthy reuse/nested behavior.
- [ ] Appropriate database/API/service/browser checks and fixed-error/privacy contracts pass with unchanged schema/domain/dependencies and source/platform evidence stated accurately.
- [ ] Independent Spec/Standards and actual separate-model review approve the source; PR media/local-only records and normal merge/issue reconciliation are verified.

## Risks / unknowns

A commit acknowledgement can fail after PostgreSQL committed. Neither automatic callback retry nor claimed rollback is safe. A rollback failure must not return an uncertain client for reuse. Pool teardown tests must clean only their own fixtures. No outcome from forced local API recovery is presented as a permanent fix or graceful join.

## Notes

The installed Drizzle helper awaited BEGIN before its try/finally client-release block. During voice closeout, five clients were idle in transaction at BEGIN and the API returned 503 while PostgreSQL and the worker stayed healthy. A private deterministic actual-store reproduction takes under a second and proves the ownership bug with pool total=1/idle=0 and failed subsequent acquisition. It does not identify the original historical trigger. Task-owned API recovery preserved all completed voice history. #40 is already complete; this is the separate shared-store defect tracked in #52, required before broader #25/Slice 1 fault-recovery acceptance.

## Follow-ups

- Issue [#25](https://github.com/justin212407/Conversations/issues/25) — include the verified transaction-failure/recovery case in combined lifecycle reconciliation.
- Issue [#26](https://github.com/justin212407/Conversations/issues/26) — retain deferred deployment/cutover evidence; local fault tests do not establish production readiness.
