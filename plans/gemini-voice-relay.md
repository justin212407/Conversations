---
status: in-progress
depends: [gemini-voice-persistence, gemini-voice-provider]
specs:
  - specs/api/conversations.md
  - specs/api/gemini-voice-storage.md
  - specs/behaviors/gemini-voice.md
  - specs/behaviors/observability.md
issues: [40]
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

- [ ] Real API/OpenAPI/one-use audio grants enforce account, conversation, Origin, purpose, JWT, expiry and exclusive ownership.
- [ ] Actual activity pipeline and durable events preserve order/identity/context across repeats, barge-in and late work.
- [ ] Ending, disconnect, restart/dependency loss, overflow and shutdown settle bounded owned resources and leave honest terminal history.
- [ ] Safe voice diagnostics and appropriate service integration/type/build/lint/security checks pass with independent review before workspace integration.

## Risks / unknowns

Browser and server cancellation can race every async stage; stale callbacks and mismatched acknowledgements must fail closed. Cross-process ending cannot assume local maps prove remote cleanup.

## Notes

Absorbs the contract stage's authenticated transport, activity authority, diagnostics and cleanup requirements. Actual production deployment/security remains #26; #44/#45 remain blocked.

## Follow-ups

Browser media/UI and final actual microphone/PostgreSQL acceptance remain downstream planned stages.
