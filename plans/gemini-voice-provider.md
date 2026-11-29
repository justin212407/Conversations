---
status: in-progress
depends: [gemini-contracts]
specs:
  - specs/behaviors/gemini-voice.md
  - specs/architecture.md
issues: [40]
---

# Plan: Implement bounded private Gemini voice transports

## Scope

Implement a server-only Google transcription/Live adapter with exact setup and joined resource ownership. This stage is independent of PostgreSQL implementation after the contract merges; it owns its package/dependency lock changes and no shared database/browser files.

## Implements

Request-scoped ASR authority, fixed-origin explicit-history Live audio, provider event/epoch safety, cancellation/timeout/privacy and no paid fallback.

## Approach

1. Define a small server-only adapter interface taking bounded activity PCM streams, prior context, cancellation and allowlisted output callbacks. Deterministic fake transport and Google transport cross the same test seam.
2. Use fixed HTTPS/WSS Developer API endpoints and private credentials. Validate WAV encoding and complete single STOP/schema-bounded transcription response; reject blocked/truncated/oversized/malformed results with fixed errors.
3. Own the Live socket directly, serialize explicit initial history even when empty, disable automatic provider VAD and stream manual current audio once with bounded setup buffering and frame accounting. Process all supported output fields independently, retain provider finality and frame ordinals, ignore native captions as durable input.
4. Bound setup, response, data/queues and abort/close settlement. Late resolution must close its resources; raw errors/URLs/close reasons never escape. No retry, resume handle, recording, tool or alternate/paid model path.
5. Run local fake HTTP/WebSocket serialization, hostile event, finality and real cancellation tests plus dependency/type/build/lint checks. Preserve the separate actual free-project probe as capability evidence, not application acceptance.

## Validation

- [x] Correct bounded request WAV/ASR parsing, STOP/schema/size/privacy failure handling and fixed origins are verified.
- [x] Exact seeded/empty history setup, manual audio, mixed output fields, finality/interruption and epoch callbacks are tested.
- [x] Setup/error/abort/timeout/late completion close owned HTTP/socket resources without hidden retries or raw-error leakage.
- [ ] Appropriate adapter/dependency/type/build/lint checks and independent review pass; stage merges before relay integration.

## Risks / unknowns

Transport success does not establish durable message ownership or human hearing. Actual free quota can change; explicit failures preserve the zero-spend policy. Any new dependency must meet the existing audit threshold.

## Notes

Absorbs the contract stage's ASR, history serialization and provider cancellation proof. Existing text worker SDK behavior stays unchanged. Implementation uses the server-only `@conversations/voice-provider` package, a minimal `BoundedLookup` export of the existing joined native resolver, and an explicit services-image COPY. Input setup queues also cap pending frame count (4,096) and encoded/envelope overhead; output is split into 4,800-byte application frames. Source-level ASR, Live and transport ownership tests run without Google inference or account access. Parent specification/standards and actual independent Command Code reviews remain pending before merge; no provider/application acceptance is inferred from local transport tests. PR creation is held for the owner's requested embedded screenshots and screen recording, coordinated by the parent.

## Follow-ups

Owned application admission, tickets and persistence integration belong to the planned relay stage.
