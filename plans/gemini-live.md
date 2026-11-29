---
status: planned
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

Aggregate and close the original #40 voice feature after its dependency-ordered implementation stages merge. Preserve personal ownership, text behavior, PostgreSQL authority and untouched Convex data. The completed provider probe is not application acceptance. Detailed execution now lives in the stage plans below; this aggregate remains planned until integrated acceptance is complete.

## Implements

Architecture, [Gemini voice behavior](../specs/behaviors/gemini-voice.md), [storage invariants](../specs/api/gemini-voice-storage.md), owned APIs/events and workspace behavior. Vapi-specific draft contracts in closed PR #35 remain historical. Stage plans absorb the corresponding original work; this aggregate does not invent a second implementation path.

## Approach

1. Complete [gemini-contracts](gemini-contracts.md): accepted continuous voice, request-scoped ASR/finality, direct explicit-history transport, owned session/storage/audio contracts and bounded real capability proof.
2. After that merges, implement [gemini-voice-persistence](gemini-voice-persistence.md) and [gemini-voice-provider](gemini-voice-provider.md). They own nonoverlapping database/shared versus private provider/dependency files and may use isolated worktrees concurrently. Each must merge before integration.
3. Complete [gemini-voice-relay](gemini-voice-relay.md) against both merged foundations, then [gemini-voice-workspace](gemini-voice-workspace.md), then [gemini-voice-acceptance](gemini-voice-acceptance.md). Never start a dependent implementation from an unmerged predecessor.
4. Audit every original #40 requirement and every validation below against exact merged source and actual evidence. Preserve the baseline/authentication distinctions from [lifecycle-evidence-reconciliation](lifecycle-evidence-reconciliation.md) and all product deferrals from [gemini-live-probe](gemini-live-probe.md).
5. Close #40 only when its acceptance is verified and implementation merged. Keep blocked PRs #44/#45 draft until that gate actually clears; their production/final acceptance is not waived. Continue the central ignored journal after each small change. Deployment remains #26.

## Validation

- [ ] Detailed Gemini behavior/API/workspace contract reviewed before product code.
- [ ] Private provider/audio transport, owned admission and text/voice exclusion verified.
- [ ] Stable ordered completed history/outbox and honest interruption/disconnect semantics verified.
- [ ] Workspace microphone/audio/captions, denial/failure and cleanup verified.
- [ ] Deterministic integration/browser/privacy tests and voice diagnostics pass.
- [ ] Real application voice plus PostgreSQL reload/reopen/context smoke passes.
- [ ] Voice regression and combined lifecycle reconciliation retain the baseline/evidence boundaries absorbed from [lifecycle-evidence-reconciliation](lifecycle-evidence-reconciliation.md); actual voice/authentication/deployment proof is not inferred from text fixtures.
- [ ] All product deferrals from [gemini-live-probe](gemini-live-probe.md) are verified through the preceding contract, transport, history, workspace, diagnostics/regression and live-application criteria.
- [ ] Reviewed feature merged; #40 and dependent acceptance reconciled with local-only change records.

## Risks / unknowns

Observed quota is not a capacity guarantee. The provider exposes no stable transcript ID and did not emit finished flags in the probe; input transcription has no universal ordering against other events. A reconnect cannot recover an unreceived transcript from a Vapi-style terminal artifact. Full-context token limits and ambiguous tails need explicit visible failure/recovery rules. Microphone/playback and automatic VAD remain untested. Railway/deployment remains deferred; hosted CI uses the owner's existing reviewed-local-gate waiver, never a fabricated hosted pass.

## Notes

#40 preserves all unfinished voice acceptance from #23. The completed [probe plan](gemini-live-probe.md) and [evidence](../docs/gemini-live-probe.md) establish only provider feasibility. Existing text implementation and completed predecessor plans remain unchanged. Update the central ignored journal after each small change; never commit/copy it or private operator captures.

## Follow-ups

Final deployed security/observability, combined lifecycle and release/cutover evidence remain #24/#25/#26. Later product slices remain out of scope.
