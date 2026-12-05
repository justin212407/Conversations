---
status: done
pr: 54
depends: [gemini-voice-acceptance]
specs:
  - specs/architecture.md
  - specs/behaviors/conversation-lifecycle.md
  - specs/api/conversations.md
  - specs/screens/workspace.md
issues: [40, 24, 25]
---

# Plan: Durable Gemini Live conversation adapter

## Scope

Aggregate and close the original #40 voice feature after its dependency-ordered implementation stages merge. Preserve personal ownership, text behavior, PostgreSQL authority and untouched Convex data. The completed provider probe is not application acceptance. Detailed execution now lives in the stage plans below; integrated acceptance is now verified and this documentation closeout reconciles the aggregate with merged code.

## Implements

Architecture, [Gemini voice behavior](../specs/behaviors/gemini-voice.md), [storage invariants](../specs/api/gemini-voice-storage.md), owned APIs/events and workspace behavior. Vapi-specific draft contracts in closed PR #35 remain historical. Stage plans absorb the corresponding original work; this aggregate does not invent a second implementation path.

## Approach

1. Complete [gemini-contracts](gemini-contracts.md): accepted continuous voice, request-scoped ASR/finality, direct explicit-history transport, owned session/storage/audio contracts and bounded real capability proof.
2. After that merges, implement [gemini-voice-persistence](gemini-voice-persistence.md) and [gemini-voice-provider](gemini-voice-provider.md). They own nonoverlapping database/shared versus private provider/dependency files and may use isolated worktrees concurrently. Each must merge before integration.
3. Complete [gemini-voice-relay](gemini-voice-relay.md) against both merged foundations, then [gemini-voice-workspace](gemini-voice-workspace.md), then [gemini-voice-acceptance](gemini-voice-acceptance.md). Never start a dependent implementation from an unmerged predecessor.
4. Audit every original #40 requirement and every validation below against exact merged source and actual evidence. Preserve the baseline/authentication distinctions from [lifecycle-evidence-reconciliation](lifecycle-evidence-reconciliation.md) and all product deferrals from [gemini-live-probe](gemini-live-probe.md).
5. Close #40 only when its acceptance is verified and implementation merged. Keep blocked PRs #44/#45 draft until that gate actually clears; their production/final acceptance is not waived. Continue the central ignored journal after each small change. Deployment remains #26.

## Validation

- [x] Detailed Gemini behavior/API/workspace contract reviewed before product code.
- [x] Private provider/audio transport, owned admission and text/voice exclusion verified.
- [x] Stable ordered completed history/outbox and honest interruption/disconnect semantics verified.
- [x] Workspace microphone/audio/captions, denial/failure and cleanup verified.
- [x] Deterministic integration/browser/privacy tests and voice diagnostics pass.
- [x] Real application voice plus PostgreSQL reload/reopen/context smoke passes.
- [x] Voice regression and combined lifecycle reconciliation retain the baseline/evidence boundaries absorbed from [lifecycle-evidence-reconciliation](lifecycle-evidence-reconciliation.md); actual voice/authentication/deployment proof is not inferred from text fixtures.
- [x] All product deferrals from [gemini-live-probe](gemini-live-probe.md) are verified through the preceding contract, transport, history, workspace, diagnostics/regression and live-application criteria.
- [x] Reviewed feature merged; #40 and dependent acceptance reconciled with local-only change records.

## Risks / unknowns

Observed quota is not a capacity guarantee. The provider exposes no stable transcript ID and did not emit finished flags in the probe; input transcription has no universal ordering against other events. A reconnect cannot recover an unreceived transcript from a Vapi-style terminal artifact. Full-context token limits and ambiguous tails need explicit visible failure/recovery rules. Physical microphone/playback and automatic VAD passed the recorded local Mac/Brave acceptance; device/noise portability remains unclaimed. Railway/deployment remains deferred; hosted CI uses the owner's existing reviewed-local-gate waiver, never a fabricated hosted pass.

## Notes

#40 preserves all unfinished voice acceptance from #23. The completed [probe plan](gemini-live-probe.md) and [evidence](../docs/gemini-live-probe.md) establish only provider feasibility. Existing text implementation and completed predecessor plans remain unchanged. Update the central ignored journal after each small change; never commit/copy it or private operator captures.

The contract, persistence, provider, relay, workspace and acceptance stages merged in PRs #46–#51 before this closeout. PR #51 merged at `6a6c387c4f89679a0138d5e8a192c7f7e6f92d68`; #40 is closed with all eight original acceptance groups checked. [The acceptance matrix](../docs/gemini-voice-acceptance.md) records physical versus generated-input versus fixture evidence, exact source/platform pins, durable history/publication and honest failures. Original Vapi #23/PR #35 remain superseded, not renamed implementations.

The later shared transaction defect #52 merged independently in reviewed PR #53 at `cab01ac1a348ba1bbf727e2b04919dc19677f84f`. Its 38 database / 342 service tests, process smoke and 12 Linux browser cases preserve voice/domain behavior; the isolated API/realtime/worker now run that main source with readiness200. Private before/after fingerprints retain all76message rows, including the four completed physical retest rows. This closes the discovered baseline defect, without retroactively attributing its fix to PR #51 or inventing a historical cause.

This PR changes documentation only and invokes no provider, authentication flow, microphone or deployment. Prior exact functional pins remain authoritative; no test count is relabeled as a new execution. The #40 gates for existing drafts #44/#45 are cleared, and #52 is complete, but each draft still requires its own remaining verification/review. #24's production criteria and #26 deployment remain open; #25 owns the final combined evidence reconciliation. No completed predecessor plan is edited and no incomplete production requirement is checked. The central incremental journal remains ignored/local-only.

## Follow-ups

- Issue [#24](https://github.com/justin212407/Conversations/issues/24) — reconcile remaining voice diagnostics/security evidence; retain actual deployed security acceptance with #26.
- Issue [#25](https://github.com/justin212407/Conversations/issues/25) — reconcile the complete voice/text lifecycle, shared transaction recovery and current hosted execution status.
- Issue [#26](https://github.com/justin212407/Conversations/issues/26) — complete the explicitly deferred production deployment, cutover and operational evidence. Later product slices remain out of scope.
