---
status: done
depends: [gemini-voice-relay]
pr: 50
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
- [x] Existing text/renderer/service-backed browser behavior remains valid, with zero text-mode microphone access.
- [x] Appropriate frontend/type/lint/build/browser checks and independent review pass; workspace stage merges before final voice acceptance.

## Risks / unknowns

Actual device rates, silence/noise and permission timing vary. MediaRecorder blobs are not raw PCM; scheduling completion is not proof of human hearing. Browser/backend finality must stay distinct.

## Notes

Absorbs the contract stage's continuous media/UI, epoch and playback cleanup requirements without forcing push-to-talk or exposing provider credentials.

Corrected ready-source host checks pass: 44 web unit tests; eleven integration tests covering the existing signed service controller, six actual browser audio cases and four rendered real-service voice flows; frontend typecheck, strict lint and production Next build with the workflow's synthetic public configuration. All seven services also build. Actual browser audio tests exercise synthetic 48 kHz input through the production verified 16 kHz Worklet/VAD, declared 24 kHz playback, exact drain timing, interruption, overflow, unsupported processing rate and track/context cleanup. Failed initialization with a rejected real-context close also prevents a replacement controller from requesting another microphone. Rendered tests use the shared session/store, real RSA verification/API/native WebSockets/PostgreSQL/outbox/realtime and fake providers; repeated equal turns, completed context, editable draft/text afterward, denial, reload, active selection/account cleanup and token-callback refresh pass.

Self-review corrected late admission/status/Stop races: callbacks retain their original run/session and exact intent UUID, terminal state dominates stale responses, and an older admission cannot clear a newer explicit session's intent or media. Independent review then identified that controller-local cleanup flags were insufficient across store/account replacement. A private document-runtime owner now claims before permission, tracks the original acquisition and early-registered audio/socket cleanup, and survives view/controller replacement. Failed setup cannot discard an unjoined close before handoff. Bounded timeout stays visibly owned; only later observed successful acquisition/resource joins release it, without retroactively changing the original failure receipt. Pending/rejected joins across selection/new-account stores, late permission and failed setup have regressions. Generated Next environment-reference drift was restored; no dependency, account, environment-secret, backend production or legacy data changes are included.

Further review now explicitly rejects binary output before session readiness and accepts a playback frame only after its native source starts; a rejected start disconnects its source and cannot become a final-frame acknowledgement. Old-admission tests observe actual server settlement without ending the newer session. A controller pagehide listener is installed before asynchronous permission, and cancelled ownership cannot allocate a late AudioContext even if the signal itself was not aborted. Screen unmount stops voice while its session provider remains mounted; unrelated rerenders preserve listening and remount never requests microphone automatically. Unit, native-browser and rendered real-service regressions cover those paths.

Functional source `ab553bca60dc267ac2e2f6a44b1ee1f6166b4fba` also passes 44 units and eleven integrations in a task-scoped Linux operator, plus the unchanged full workspace browser gate: eight renderer/service flows, exact durable context/replay, failure/retry, real socket recovery, fresh ticket, account/session scope, diagnostic privacy and zero text-mode microphone requests, with cleanup confirmed. The macOS gate correctly refuses its Linux `/proc` prerequisite. BuildKit could not verify the registry certificate for its Dockerfile frontend, so the operator alone uses the legacy builder without disabling TLS verification or changing the product gate. A fresh npm download attempt failed; identical lock/manifests permitted a frozen offline installation from the pinned prior Linux dependency image before rebuilding the tracked source and all services. A private wrapper quoting error was corrected before application checks; failed receipts remain recorded.

Independent final Spec and Standards reviews are clear. Actual separate local Command Code `stealth/glyph-cluster:free` reviews approve controller, media composition, unit tests and browser tests at the functional source. The initial controller timeout has no verdict and is not approval. Media rereview included previously omitted timestamp/controller context and confirmed that validation, pagehide cleanup and direct-action acquisition guards are already enforced by their owning modules. No redundant production changes were made for those unreachable premises.

PR #50 embeds two inspected 1440x1000 UI screenshots and a 12.24-second screen recording of the real shared workspace/service flow with synthetic account/media/provider inputs. Remote assets were read back before all temporary local media was deleted. Separate owner Clerk personal authentication, API access and reload were verified on the unchanged merged baseline; physical microphone/hearing and real Google application acceptance remain unverified and belong to the dependent plan. The owner's existing hosted-CI billing-lock waiver applies; hosted execution is never represented as passing. The parent verifies final-head annotations and zero executed steps before normal exact-head merge. No billing activation, paid fallback, owner-history mutation or new Google inference occurred.

## Follow-ups

- Deferred to [gemini-voice-acceptance](gemini-voice-acceptance.md) — verify physical microphone/playback and the real free-project application lifecycle in a fresh isolated synthetic conversation, complete PostgreSQL/outbox reload and new-session context, reconcile all original #40 criteria, and keep #44/#45 draft/blocked until verified implementation is merged and #40 closes. Deployment remains #26.
