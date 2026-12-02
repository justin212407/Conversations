---
status: done
depends: [gemini-voice-persistence, gemini-voice-provider]
specs:
  - specs/api/conversations.md
  - specs/api/gemini-voice-storage.md
  - specs/behaviors/gemini-voice.md
  - specs/behaviors/observability.md
issues: [40]
pr: 49
---

# Plan: Integrate the authenticated Gemini voice relay

## Scope

Join the merged durable voice store and private provider adapter through owned API routes, one-use audio tickets and bounded audio transport. Do not move database writes into realtime or the browser.

## Implements

Admission/status/end, purpose/Origin/JWT-bound audio ownership, activity pipeline, exact playout acknowledgement, diagnostics and recovery.

## Approach

1. Register validated real routes/OpenAPI only when implemented. Issue one-use short-lived purpose-specific grants, re-verify Clerk/ownership at claim and periodically, and prevent concurrent provider owners across processes.
2. Atomically register/fence the activity and snapshot prior completed context, then open its fresh Live epoch while capturing/streaming bounded PCM. After input end, run request-scoped ASR alongside Live output; commit authoritative user text before any assistant completion. Fail/cancel provisional output honestly if ASR fails. Fence old epochs immediately on barge-in; never use native input captions for final writes.
3. Match completed authoritative user, provider finality and exact sent final-frame acknowledgement before assistant completion. Join owned provider/transcription cleanup before releasing ending admission; poll durable ending/lease state and recover expired sessions with bounded work.
4. Apply fixed session/queue/frame/time bounds, fixed safe errors, graceful shutdown and existing allowlisted voice diagnostics without transcript/URL/key/audio leakage. Missing telemetry cannot repeat generation.
5. Test actual HTTP/WebSocket/API/database access, replay/race/finality/interrupt/restart/expiry/privacy/cleanup paths with fake provider transport, keeping real-provider proof separate.

## Validation

- [x] Real API/OpenAPI/one-use audio grants enforce account, conversation, Origin, purpose, JWT, expiry and exclusive ownership.
- [x] Actual activity pipeline and durable events preserve order/identity/context across repeats, barge-in and late work.
- [x] Ending, disconnect, restart/dependency loss, overflow and shutdown settle bounded owned resources and leave honest terminal history.
- [x] Safe voice diagnostics and appropriate service integration/type/build/lint/security checks pass with independent review before workspace integration.

## Risks / unknowns

Browser and server cancellation can race every async stage; stale callbacks and mismatched acknowledgements must fail closed. Cross-process ending cannot assume local maps prove remote cleanup.

## Notes

Functional source `495d23f481625722f8f0c60b0b8cafcbc0319acd` passes all 292 service tests, including 59 API tests, seven service builds/typechecks/lint, two legacy compatibility checks and regression-gate lint. The rebuilt nonroot Node 22 Linux image `b54f30a86105` passes 127 actual API/provider tests against isolated PostgreSQL/Redis with a read-only filesystem and no provider key. PR #49 embeds two screenshots and a decoded 25.56-second recording of the actual 47-test focused relay run; temporary local media was removed after verified upload and body readback. These are synthetic signed-session/backend proofs, not product microphone or live Google acceptance.

Independent Spec review cleared all findings. Standards found no hard violation and one nonblocking possible extraction of duplicated original-owner settlement confirmation. Separate actual local Command Code free Glyph reviews cleared admission/recovery, activity ownership and tests/dependencies. Review-discovered failed-persistence capacity retention and skipped-request interruption defects have deterministic regressions. Database-only settlement retries require confirmed resource joins; failed provider joins remain visibly owned. Replayed audio/provider work is never a recovery mechanism.

The realtime TTL assertion now compares Redis's absolute expiry with the host request/JWT deadline after measured VM clock skew; the provider fixture separately awaits peer close after client-local joining. Minimal ws 8.23.1/cross-spawn 7.1.2 patches clear current high/critical advisories without unrelated lock upgrades. The fresh audit reports high 0 / critical 0, with low 5 / moderate 33 retained under the existing gate. Hosted CI remains unexecuted because of GitHub account billing; the owner's explicit waiver uses reviewed local checks and does not claim hosted success. No additional Google inference, billing activation or paid fallback occurred.

Absorbs the contract stage's authenticated transport, activity authority, diagnostics and cleanup requirements. Actual production deployment/security remains #26; #44/#45 remain blocked.

## Follow-ups

- Deferred to [gemini-voice-workspace](gemini-voice-workspace.md) — continuous browser capture/VAD, playback and workspace controls after this relay merges; its approach and validation explicitly absorb this follow-up.
- Deferred to [gemini-voice-acceptance](gemini-voice-acceptance.md) — actual free-project application microphone, durable history/reload/context and failure lifecycle after workspace integration; its approach and validation explicitly absorb this follow-up.
- Issue [#40](https://github.com/justin212407/Conversations/issues/40) — complete voice acceptance remains open; draft PRs #44/#45 stay blocked until it is verified, closed and merged.
- Issue [#26](https://github.com/justin212407/Conversations/issues/26) — deployed security and release evidence.
