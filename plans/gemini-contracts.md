---
status: done
depends: [workspace, workspace-browser-regression, gemini-live-probe]
specs:
  - specs/architecture.md
  - specs/behaviors/gemini-voice.md
  - specs/behaviors/conversation-lifecycle.md
  - specs/api/conversations.md
  - specs/api/gemini-voice-storage.md
  - specs/screens/workspace.md
issues: [40]
pr: 46
---

# Plan: Accept the Gemini voice contract and provider capability path

## Scope

Replace remaining active Vapi transcript/callback assumptions with a concrete Gemini voice, audio, session and durable-history contract. Settle the additive request-scoped user transcription and explicit-history direct Live transport before product implementation. Keep the existing text workspace and Convex data unchanged. This stage is documentation and bounded operator proof, not delivered application voice.

## Implements

The voice behavior/storage contract, desired API/workspace flow and architecture provider ownership, with an ordered implementation DAG for the remaining #40 feature.

## Approach

1. Preserve and publish the prior primary-source implementation research; investigate native transcript finality and request-scoped free Google ASR as an explicit contract choice. Record accuracy, latency, quota and playback acknowledgement limits.
2. Specify continuous capture, server-owned activity identities, request-scoped ASR, a fresh explicitly seeded Live response epoch, interrupted tails, one-use purpose-specific audio admission, durable transactions and bounded cleanup/recovery. Remove active Vapi callback/final-report wording while retaining historical evidence.
3. Recheck the exact existing project/key's Free Tier billing state and usable Live/transcription quotas without enabling billing. Execute a strictly bounded synthetic transcription plus explicit-history/empty-history Live proof with no retry or paid fallback. Keep all raw audio/transcripts/keys/handles and the operator script outside Git.
4. Review the exact contract, bounded observed evidence and planned implementation stages independently, including the owner's local Command Code model review gate. Amend the contract if actual evidence fails rather than claiming missing capabilities.
5. Merge this stage before persistence/provider implementation. Keep #40's full feature acceptance open and draft PRs #44/#45 blocked. Update the central ignored journal after each small change; never copy or commit it.

## Validation

- [x] Current primary-source research and exact contract resolve transcript authority, history setup, interruption, admission and browser flow without invented provider guarantees.
- [x] Exact free-project/key, billing state and both model quotas are verified before inference.
- [x] Bounded real request-scoped transcription and explicit seeded/empty-history Live audio behavior are recorded honestly, with joined cleanup and no paid fallback.
- [x] All active provider/API/workspace assumptions and implementation plans agree; scoped Markdown/link/diff/plan checks pass.
- [x] Independent specification, standards and actual separate-model review clear the exact stage; this contract/proof stage merges before its dependents.

## Risks / unknowns

ASR terminal response gives request attribution, not perfect recognition. Native input transcription has no required activity/finality field. History seeding must reach the wire; pinned SDK configuration alone is insufficient. The actual free model quotas may reject requests. Empty history, connection cancellation and added ASR latency need observation. No missing access authorizes billing or a production auth bypass.

## Notes

Started from main `bbcd12a` on the owner's explicit instruction to complete #40. User re-enabled normal Brave debugging for current zero-cost account proof. The [bounded observed proof](../docs/gemini-voice-contract-probe.md) passes three ASR requests/three cleanly closed Live sockets across two distinct runs, including empty/seeded history and concurrent output before ASR completion. Independent specification/standards reviews clear corrected functional head `5e1fb328`; actual local Command Code free Glyph reviewed the full diff, identified only the API table break, and approved its correction with no tools. Scoped formatting/link/diff/DAG checks pass. Hosted run `46204230059` did not start because of the verified account billing lock (zero job steps); the owner's existing reviewed-local-check waiver applies. This closeout receives a final metadata review before merge. No application microphone/PostgreSQL acceptance is claimed. Browser/control/account captures remain private. The original completed probe and predecessor plans stay frozen; application voice is still unimplemented.

## Follow-ups

- Deferred to [gemini-voice-persistence](gemini-voice-persistence.md) — owned session/activity/shared identities, transactional history/outbox and restart fences.
- Deferred to [gemini-voice-provider](gemini-voice-provider.md) — actual bounded ASR/direct Live adapter, exact setup and cancellation/privacy checks.
- Deferred to [gemini-voice-relay](gemini-voice-relay.md) — authenticated purpose-specific audio admission, concurrent pipeline, diagnostics and resource cleanup.
- Deferred to [gemini-voice-workspace](gemini-voice-workspace.md) — continuous capture/playback/epochs and accessible voice UI.
- Deferred to [gemini-voice-acceptance](gemini-voice-acceptance.md) — actual integrated microphone/PostgreSQL/reload/context and final source/review evidence.

These planned stages absorb their requirements and validation in this same planning change. The aggregate [gemini-live](gemini-live.md) remains responsible for original #40 closeout and the #44/#45 gate.
