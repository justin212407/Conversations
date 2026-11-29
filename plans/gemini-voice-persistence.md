---
status: in-progress
depends: [gemini-contracts]
specs:
  - specs/api/gemini-voice-storage.md
  - specs/behaviors/gemini-voice.md
  - specs/behaviors/conversation-lifecycle.md
issues: [40]
---

# Plan: Persist owned Gemini voice sessions and activities

## Scope

Add the shared application session/activity contracts and additive PostgreSQL voice ledger behind the existing owned store/operation/outbox seam. No provider socket or browser media implementation belongs in this stage.

## Implements

Voice session admission, request replay, text/voice exclusion, activity/message identity, transcript/failure finalization, ending and restart/expiry invariants.

## Approach

1. Extend browser-safe application projections/schemas with provider-free voice state, purpose-specific control/frame bounds and explicit text/voice operation kind while retaining existing text compatibility.
2. Add versioned additive session/activity migrations, constraints and a store interface using the same owned-conversation lock, message/event allocators and transactional outbox. Preserve account-scoped request identity across command kinds.
3. Implement idempotent start/claim/status/ending, fixed deadlines and exclusive ownership tokens; stable activity admission and equal-utterance identity; user ASR commit and provider/ack-bound assistant finalization. New activity interrupts only unresolved tails, retaining completed history.
4. Implement bounded expired-session recovery and late-token fencing. No provider I/O inside transactions and no audio/credentials/provider objects in storage.
5. Exercise actual isolated PostgreSQL replay/race/ownership/outbox/context/expiry tests and prior text invariants; record exact verification and review before merge.

## Validation

- [ ] Additive migrations/constraints and shared voice projections pass checks without changing existing Convex data or text behavior.
- [ ] Account ownership, cross-mode/concurrent admission and global request replay/conflict preserve one active operation.
- [ ] Stable activity/message identities, ordered completion/interruption and transactional event replay preserve repeated equal utterances.
- [ ] Ending, expiry/restart, stale tokens and malformed/future/duplicate transitions fail safely without rewriting completed history.
- [ ] Appropriate PostgreSQL/shared/type/build/lint tests and independent review pass; stage is merged before relay integration.

## Risks / unknowns

Late ASR/provider completion and concurrent stop/start must serialize correctly. Extending common projections must not loosen strict object validation or text retry semantics. Completed input/output bounds remain explicit.

## Notes

Absorbs the contract stage's durable admission/history/outbox/recovery requirements. The generic trusted-adapter helper is insufficient without the session fence; deepen existing write ownership rather than creating a competing protocol.

## Follow-ups

Provider I/O is owned by the planned provider and relay stages; browser/actual-voice acceptance remains later in the DAG.
