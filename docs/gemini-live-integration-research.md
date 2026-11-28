# Gemini Live integration: implementation research

Researched 2026-11-27 for [#40](https://github.com/justin212407/Conversations/issues/40), against merged `6ed523c`. This is research and a proposed sequence, not an accepted detailed contract or application implementation. No inference, browser/account access, credentials, billing or provider-resource changes were performed.

The subsequent [transcript contract investigation](gemini-live-transcript-contract.md) and [current behavior contract](../specs/behaviors/gemini-voice.md) resolve the design choices below, including request-scoped user ASR alongside native Live audio. This earlier note remains supporting research rather than an implementation claim.

## Recommendation

Proceed with the API-owned Gemini relay already selected in [architecture](../specs/architecture.md), preserving the existing text worker and durable event path. First resolve explicit history seeding and transcript finality; then build admission/persistence, server audio and browser audio in dependency order. A working microphone demo alone cannot close #40.

The [existing probe](gemini-live-probe.md) establishes controlled audio/transcription, repeated utterances, manual interruption and fresh-session recall. Its completed record was private JSON, not PostgreSQL; browser capture/playback and automatic VAD are untested. The following design recommendations are engineering inferences from the cited contracts and repository inspection.

## Proposed flow and existing reuse

```mermaid
flowchart LR
  Browser[Workspace microphone and playback] <-->|Authenticated bounded audio socket| API[API voice adapter and session owner]
  API <-->|Private Developer API socket| Gemini[Gemini Live]
  API -->|Owned transaction| DB[PostgreSQL messages and outbox]
  DB --> Relay[Existing durable event relay]
  Relay --> RT[Existing realtime service]
  RT -->|Application events| Browser
```

Google supports backend proxying; direct device connections use ephemeral tokens. Such a token secures a browser connection but does not make browser-reported captions authoritative to our API. Keep the Google key and provider socket on the server. [Implementation approaches](https://aistudio.google.com/docs/live-api#implementation-approach), [ephemeral tokens](https://aistudio.google.com/docs/live-api/ephemeral-tokens).

The smallest proposed transport change is a purpose-specific audio WebSocket on the API, alongside the existing realtime event connection. A realtime-to-API streaming proxy is an alternative, but adds another protocol and backpressure boundary. Review this choice explicitly before implementation. Reuse the authorization pattern in [API realtime grants](../apps/api/src/realtime.ts), with a separate audio-purpose capability bound to account, conversation, session, Origin and expiry; a history subscription ticket must not grant audio admission. The [current realtime gateway](../apps/realtime/src/gateway.ts) accepts small strict controls and delivers application events; it is not already a binary microphone relay.

The existing [database schema](../packages/database/src/schema.ts) supplies voice enums and one active operation per conversation, but no implemented Gemini session/turn ledger. Reuse [ownership locking](../packages/database/src/access.ts), message/event sequence allocation in [commands](../packages/database/src/commands.ts), and the transactional [outbox helper](../packages/database/src/events.ts). Add registered session/lease and activity/turn receipts, with unique identities persisted before acknowledged completion. The generic `persistFinalMessage` helper currently lacks a specific voice-session fence; calling it with fresh UUIDs is insufficient. Deepen that transaction boundary rather than creating a second write path. No provider I/O belongs inside a held database transaction.

## Browser audio and lifecycle

Start capture only from an explicit user action. Obtain permission before creating a provider session; denial leaves text usable. Account changes, navigation and Stop must stop every owned track, including tracks returned by a late permission promise. Permission, secure-context behavior and track ownership follow the [Media Capture specification](https://www.w3.org/TR/mediacapture-streams/).

Use an AudioWorklet to collect mono samples, convert from the actual audio context rate and encode PCM16LE. Requesting a sample rate is not proof that captured samples match it. Batch bounded chunks, for example 20–100ms (640–3200 bytes at 16kHz/16-bit/mono), with frame ordinals and a session epoch. Use explicit resampling quality tests rather than merely relabeling MIME. Worklets, scheduling, context states and resource closure are defined in [Web Audio](https://www.w3.org/TR/webaudio/). `MediaRecorder` produces encoded recording data according to its MIME/codec configuration; its blobs cannot simply be labeled raw PCM. [Recording specification](https://www.w3.org/TR/mediastream-recording/).

Send raw 16kHz PCM to Google and decode returned PCM at its declared rate; the probe received 24kHz mono. Native responses use AUDIO plus output transcription. [SDK audio guide](https://aistudio.google.com/docs/live-api/get-started-sdk#sending-audio), [capabilities](https://aistudio.google.com/docs/live-api/capabilities#response-modalities).

Schedule playback through one bounded queue. Stop scheduled sources and invalidate their epoch immediately on interruption, not only after waiting for a server acknowledgement. Keep Stop on a bounded control path outside audio conversion/playback queues; do not let application audio work prevent cleanup. Bound socket `bufferedAmount` and playback duration; overflow is an explicit failure, not unbounded delay. The [WebSockets standard](https://websockets.spec.whatwg.org/#dom-websocket-bufferedamount) defines queued bytes, not application-level backpressure or delivery acknowledgement. Keep provisional captions separate from the persisted message rows.

## Important SDK compatibility gap

Current Gemini 3.8/3.1 guidance names the Python-spelled `history_config.initial_history_in_client_content` setting; its JSON/wire spelling is `historyConfig.initialHistoryInClientContent`. The wire reference defines the enabled mode: after setup, send initial structured history ending with `turnComplete: true` before realtime input; that initial history does not trigger a model call. This differs from assuming the earlier probe's successful `turnComplete: false` seed is the entire documented explicit-history protocol. [History guide](https://aistudio.google.com/docs/live-api/capabilities#incremental-updates), [HistoryConfig wire definition](https://aistudio.google.com/api-reference/live#HistoryConfig).

The installed `@google/genai` 2.32.0 declarations match its [pinned types](https://github.com/googleapis/js-genai/blob/v2.32.0/src/types.ts): `HistoryConfig` exists on `LiveClientSetup`, but is missing from `LiveConnectConfig`. Its [connect converter](https://github.com/googleapis/js-genai/blob/v2.32.0/src/converters/_live_converters.ts) likewise omits this field in `liveConnectConfigToMldev`, although the lower-level setup converter supports it. An extra property/type assertion on `ai.live.connect({config: ...})` would not make the field reach the wire.

Choose a reviewed narrow SDK correction, a verified compatible SDK upgrade, or an application-owned direct WebSocket adapter. Test exact serialized setup before choosing. A correction must address actual outgoing serialization, not only TypeScript declarations. A direct adapter offers explicit connection ownership but takes responsibility for framing, validation and lifecycle behavior. No option is implemented or live-verified here.

The [pinned Live source](https://github.com/googleapis/js-genai/blob/v2.32.0/src/live.ts) also waits for socket open/setup before returning a session. A timeout around its promise alone does not prove the still-pending socket was canceled. Own setup cancellation, early-close/error settlement and late resolution, and prove cleanup. SDK URLs can contain the key: never export raw exceptions, socket URLs or close reasons.

## Transcript identity and completion: the principal contract decision

The [wire contract](https://aistudio.google.com/api-reference/live#BidiGenerateContentServerContent) makes input transcription independent and unordered. Output transcription ends before generation completion or interruption, followed by turn completion. Optional transcript offsets are not required activity IDs. `interimInputTranscription` can change; it is provisional. No mandatory finality flag/turn ID is provided for arbitrary input attribution. Some current reference text mentions playback-status reporting, but does not supply an implemented reporting path in the pinned SDK; do not base acceptance on it.

Recommended rules to review:

- Allocate identities from the application session and monotonically increasing activity/turn ordinal. Content hashes check consistency; they never identify an utterance. Preserve consecutive equal content.
- Track input and output independently, processing all fields in a provider event. Do not mark the user transcript complete merely because the assistant completed a response.
- Define an explicit user-transcript sealing rule before writing completed history. A quiet timer, the latest open client activity or an application UUID cannot prove that an unordered provider transcript belongs to it. Ambiguous/missing input must time out visibly and remain interrupted/unresolved.
- Initially consider serialized manual activities, if that interaction is accepted. It narrows association ambiguity but does not itself prove transcription finality. Continuous automatic VAD and barge-in require separate attribution/finality evidence. The guide documents manual start/end and recommends sufficient pre-speech buffering and at least 500ms silence tolerance for client VAD. [VAD guidance](https://aistudio.google.com/docs/live-api/capabilities#voice-activity-detection-vad).
- On barge-in, keep the cut assistant tail interrupted unless an explicitly reviewed contract justifies more. Received/generated audio is not proof of listener playback; never append an unspoken planned remainder. A following user utterance must not silently inherit the interrupted turn's identity. [Interruption behavior](https://aistudio.google.com/docs/live-api/capabilities#interruptions).

If the native stream cannot support the required user sealing rule, stop and review an alternative server-authoritative transcription request with request-scoped finality. That adds another ASR operation and quota/latency tradeoffs; it is a fallback design decision, not permission to use browser captions or silently change the accepted voice experience. This research does not establish native durable finality for every failure/interruption case.

## Context, recovery and zero-spend operation

Build every new provider session from [completedContext](../packages/database/src/context.ts): ordered PostgreSQL completed messages, original roles, repeated entries retained. The existing bounds are 100 messages/64,000 characters; check provider limits too and fail explicitly rather than summarizing or cropping history. Gemini 3.8 Live documents a 131,072-token input limit. [Model reference](https://aistudio.google.com/docs/models/gemini-3.8-live).

Provider resumption is an optional transport optimization. Google documents roughly ten-minute connection lifetimes, fifteen-minute uncompressed audio sessions and two-hour resumption handles; resuming during generation can lose data. It does not recover an unreceived application transcript or replace durable replay. Prefer a bounded initial session lifetime, explicit ending and a fresh PostgreSQL-seeded session before adding transparent migration. [Session management](https://aistudio.google.com/docs/live-api/session-management).

On API restart, expire/reconcile owned voice leases and reject old epochs before admitting replacement work. Browser reconnection restores durable history first; it must not replay buffered microphone audio or silently start a new model session. Stop/shutdown has a hard deadline and a joined socket owner. Completed text remains available when voice fails.

Use the existing verified free project/model only, without tools, automatic paid fallback or billing activation. The observed 65K TPM and Unlimited RPM/RPD labels are account-specific; capacity can vary. Handle quota errors visibly with bounded manual retry. Free-tier content may improve Google products, so tests use synthetic speech. [Quota](https://aistudio.google.com/docs/rate-limits), [pricing](https://aistudio.google.com/docs/pricing#gemini-3.8-live).

## Suggested dependent PR sequence

| Stage                                   | Scope                                                                                                                                                           | Exit evidence                                                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Contracts and SDK transport decision | Reconcile Vapi route/final-report language in lifecycle/API/workspace specs; define audio endpoint, activity/finality and lease rules; resolve setup-field gap. | Independent contract review, exact offline serialization/cancellation tests, narrowly bounded follow-up capability evidence where needed. |
| 2. Session admission and durable ledger | Owned idempotent start/stop/status, text/voice exclusion, activity/turn identity, short transactions and outbox, restart/expiry fences.                         | PostgreSQL race/replay/ownership tests; repeated equal turns retain distinct IDs; stale sessions cannot write.                            |
| 3. Server relay and ingestion           | Private provider adapter, bounded audio/control transport, setup/context, transcript reducer and safe failures.                                                 | Fake-provider ordering/finality/interrupt/disconnect tests, quota/error redaction and actual socket cleanup; no guessed completed tails.  |
| 4. Workspace audio                      | Worklet PCM capture, playback/caption UI, account epochs, denied/late permission and immediate Stop.                                                            | Real browser microphone fixture/audio scheduling, full cleanup, text unaffected; then representative actual microphone/speaker check.     |
| 5. Combined acceptance                  | Actual voice through PostgreSQL/realtime, reload/reopen/new session, diagnostics and regression evidence.                                                       | Full durable context/identity proof, interruption/failure/denial evidence, #24/#25 voice closeout; deployed evidence stays #26.           |

Merge each dependency before starting its successor. The existing [Gemini implementation plan](../plans/gemini-live.md) owns this work; this note does not split or amend it. #24/#25 can improve independent foundations now, but their complete voice acceptance still depends on #40.

Critical tests include input arriving after `turnComplete`, missing/optional finality fields, multiple fields in one message, equal consecutive utterances, barge-in with a late prior transcript, duplicate/stale application delivery, disconnect before commit and after commit/before acknowledgement, two concurrent starts or text/voice races, cross-account ticket/session misuse, missing explicit setup history, queue overflow, quota denial, and setup/permission callbacks resolving after Stop. A deterministic passing reducer is necessary; it cannot establish undocumented provider guarantees.

This research note supplies design evidence only. Product implementation and acceptance remain governed by #40 and its implementation plan.
