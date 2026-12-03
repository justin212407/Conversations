---
status: in-progress
depends: [gemini-voice-relay]
specs:
  - specs/screens/workspace.md
  - specs/behaviors/gemini-voice.md
issues: [40]
---

# Plan: Add continuous Gemini voice to the personal workspace

## Scope

Integrate explicit microphone permission, continuous activity capture, playback, captions and lifecycle cleanup with the existing personal text workspace and shared session/store boundary.

## Implements

The agreed voice screen flow, verified PCM processing, natural interruption, bounded playback/frame acknowledgements and honest reload/account cleanup.

## Approach

1. Absorb the browser media/control follow-up from [gemini-voice-relay](gemini-voice-relay.md) through this plan's existing approach and validation. Add provider-free client transport/controller seams using existing account/token/configuration inputs and bounded unresolved intent identity. Obtain permission before admission; never request microphone in text mode or auto-start on reload.
2. Capture through a verified actual16kHz AudioContext/worklet, bounded PCM/pre-roll and natural speech/silence detection. Fail unsupported audio safely rather than relabeling samples. Send only registered activity frames/controls; discard buffered audio on disconnect.
3. Decode declared24kHz output, bound scheduling, clear sources immediately on new speech/Stop/identity change and acknowledge only the exact final drained frame. Captions remain provisional beside authoritative stored messages.
4. Add accessible starting/listening/transcribing/speaking/ending/interrupted feedback and Start/Stop/Check controls. Preserve draft/history and text-after-denial/failure; voice cannot use text-worker retry.
5. Test activity/audio/controller/session/account/late permission cleanup and actual browser audio scheduling with synthetic fixtures. Keep real microphone/speaker and full PostgreSQL acceptance for the downstream verification stage.

## Validation

- [x] Explicit permission/admission flow, byte/rate/VAD/frame handling and bounded intent/connection ownership pass focused tests (deferred from [gemini-voice-relay](gemini-voice-relay.md)).
- [x] Playback, exact final-frame acknowledgement, immediate interruption and all late permission/account/navigation/Stop cleanup paths pass.
- [ ] Existing text/renderer/service-backed browser behavior remains valid, with zero text-mode microphone access.
- [ ] Appropriate frontend/type/lint/build/browser checks and independent review pass; workspace stage merges before final voice acceptance.

## Risks / unknowns

Actual device rates, silence/noise and permission timing vary. MediaRecorder blobs are not raw PCM; scheduling completion is not proof of human hearing. Browser/backend finality must stay distinct.

## Notes

Absorbs the contract stage's continuous media/UI, epoch and playback cleanup requirements without forcing push-to-talk or exposing provider credentials.

Corrected ready-source host checks pass: 44 web unit tests; eleven integration tests covering the existing signed service controller, six actual browser audio cases and four rendered real-service voice flows; frontend typecheck, strict lint and production Next build with the workflow's synthetic public configuration. All seven services also build. Actual browser audio tests exercise synthetic 48 kHz input through the production verified 16 kHz Worklet/VAD, declared 24 kHz playback, exact drain timing, interruption, overflow, unsupported processing rate and track/context cleanup. Failed initialization with a rejected real-context close also prevents a replacement controller from requesting another microphone. Rendered tests use the shared session/store, real RSA verification/API/native WebSockets/PostgreSQL/outbox/realtime and fake providers; repeated equal turns, completed context, editable draft/text afterward, denial, reload, active selection/account cleanup and token-callback refresh pass.

Self-review corrected late admission/status/Stop races: callbacks retain their original run/session and exact intent UUID, terminal state dominates stale responses, and an older admission cannot clear a newer explicit session's intent or media. Independent review then identified that controller-local cleanup flags were insufficient across store/account replacement. A private document-runtime owner now claims before permission, tracks the original acquisition and early-registered audio/socket cleanup, and survives view/controller replacement. Failed setup cannot discard an unjoined close before handoff. Bounded timeout stays visibly owned; only later observed successful acquisition/resource joins release it, without retroactively changing the original failure receipt. Pending/rejected joins across selection/new-account stores, late permission and failed setup have regressions. Generated Next environment-reference drift was restored; no dependency, account, environment-secret, backend production or legacy data changes are included.

Further review now explicitly rejects binary output before session readiness and accepts a playback frame only after its native source starts; a rejected start disconnects its source and cannot become a final-frame acknowledgement. Old-admission tests observe actual server settlement without ending the newer session. A controller pagehide listener is installed before asynchronous permission, and cancelled ownership cannot allocate a late AudioContext even if the signal itself was not aborted. Screen unmount stops voice while its session provider remains mounted; unrelated rerenders preserve listening and remount never requests microphone automatically. Unit, native-browser and rendered real-service regressions cover those paths.

The unchanged full workspace browser gate fails on macOS at its intentional Linux `/proc` fixture-platform prerequisite, with cleanup confirmed. The parent passed the historical ownership-correction source in an isolated Linux operator and will rerun corrected-source verification, independent reviews, media capture and closeout before merge. The remaining validation boxes stay unchecked until those gates complete. These synthetic checks do not establish physical microphone/hearing or real Google application acceptance; that evidence remains in the dependent acceptance plan. No billing activation, paid fallback or provider inference occurred.

## Follow-ups

Real microphone/playback and complete PostgreSQL reload/context/diagnostics/regression proof belongs to the planned acceptance stage.
