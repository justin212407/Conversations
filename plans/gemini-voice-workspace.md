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

- [ ] Explicit permission/admission flow, byte/rate/VAD/frame handling and bounded intent/connection ownership pass focused tests (deferred from [gemini-voice-relay](gemini-voice-relay.md)).
- [ ] Playback, exact final-frame acknowledgement, immediate interruption and all late permission/account/navigation/Stop cleanup paths pass.
- [ ] Existing text/renderer/service-backed browser behavior remains valid, with zero text-mode microphone access.
- [ ] Appropriate frontend/type/lint/build/browser checks and independent review pass; workspace stage merges before final voice acceptance.

## Risks / unknowns

Actual device rates, silence/noise and permission timing vary. MediaRecorder blobs are not raw PCM; scheduling completion is not proof of human hearing. Browser/backend finality must stay distinct.

## Notes

Absorbs the contract stage's continuous media/UI, epoch and playback cleanup requirements without forcing push-to-talk or exposing provider credentials.

## Follow-ups

Real microphone/playback and complete PostgreSQL reload/context/diagnostics/regression proof belongs to the planned acceptance stage.
