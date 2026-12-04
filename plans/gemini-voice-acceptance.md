---
status: in-progress
depends: [gemini-voice-workspace]
specs:
  - specs/behaviors/gemini-voice.md
  - specs/behaviors/service-regression.md
  - specs/screens/workspace.md
issues: [40]
---

# Plan: Verify the real durable Gemini voice lifecycle

## Scope

Prove the integrated free-provider application voice/text lifecycle before #40 completion. Correct the private transcription parser’s rejection of documented opaque `thoughtSignature` metadata discovered in actual application use, without changing transcript authority or finality. Correct the live-discovered heard-reply/unfinished-ASR race by gating audible response delivery on authoritative user persistence, with bounded transient retention and unchanged playback finality/Stop/barge-in safety. Keep deployment/cutover under #26 and blocked follow-up PRs #44/#45 unmerged until #40 actually closes.

## Implements

All remaining #40 acceptance across exact source, authentication/audio, trusted durable history, interruption/recovery, diagnostics and separate automated/live evidence.

## Approach

1. Audit implemented source and original eight #40 criteria; fill genuine missing tests/diagnostics alongside relevant feature ownership without manufacturing capability from fixtures.
2. Run appropriate isolated shared/database/API/provider/workspace/regression/audit gates. Retain the existing deterministic signed-session versus separately recorded real Clerk distinction and actual hosted-CI status.
3. Absorb the actual microphone/history lifecycle follow-ups from [gemini-voice-relay](gemini-voice-relay.md) and [gemini-voice-workspace](gemini-voice-workspace.md) through this plan's existing real-application checks. Use a fresh isolated database/conversation containing only synthetic content; preserve the separately verified owner baseline history untouched. Recheck the exact existing free project/key and quotas before bounded synthetic real audio through the actual adapters. Verify application microphone/playback, user/assistant persistence, repeated identities, reload/reopen/new-session context, interruption/denial/provider failure and usable text afterward. Do not claim owner hardware heard audio from byte-only fixtures.
4. Independently review exact source and actual local Command Code model verdicts, preserve private raw captures and update the ignored local journal after each small change. Merge every dependent stage before this stage.
5. Reconcile #40 and aggregate plan only after required acceptance is verified and implementation merged. #44/#45 may then be reassessed, never automatically merged merely because the blocker cleared. Production evidence remains #26.

## Validation

- [ ] Appropriate automated/store/provider/browser/service/security checks pass at the final source with source/platform/evidence boundaries explicit.
- [ ] Actual free-project application microphone/audio, PostgreSQL identities/outbox/reload/new-session full context are verified using the isolated synthetic conversation, with original #40 criteria reconciled and #44/#45 still gated until verified merge and issue closure (deferred from [gemini-voice-relay](gemini-voice-relay.md) and [gemini-voice-workspace](gemini-voice-workspace.md)).
- [ ] Interrupt/late work/denial/failure/cleanup and usable text afterward are verified without paid fallback or fabricated hearing/finality claims.
- [ ] Independent exact-source and separate-model reviews clear the implementation; all original #40 acceptance is reconciled only after verified merge.

## Risks / unknowns

Free quota/account access and representative microphone/playback verification may require operator interaction. No absence authorizes paid inference or auth bypass. Hosted billing lock is a documented waiver, never passing CI. Deployment is not inferred from local success.

## Notes

Absorbs the contract stage's actual integrated voice verification, source/evidence privacy and all original #40 acceptance. Existing completed text and probe plans remain frozen.

The [eight-group acceptance matrix](../docs/gemini-voice-acceptance.md) audits merged main `8611fba2626b3bc3c6d813704e5bade856eea142` against the original issue. Private adapters, ownership/finality/persistence, native browser processing and allowlisted voice diagnostics are implemented and have scoped recorded evidence. The genuine deterministic gaps are integrated fresh-document/list/reopen/new-session exact context and integrated ASR/provider failure followed by normal text; this stage adds those assertions through existing real-service rendered fixtures. That deterministic audit did not expose the later real-response parser defect below. No diagnostics redesign is indicated; complete real free-project application acceptance remains separately pending with the parent.

Own frozen installation, all seven service builds, five targeted rendered cases, scoped strict lint and documentation checks pass. An initial host run failed the three speech-dependent cases when running AudioContexts had stalled clocks and produced no Worklet frames; the two non-speech cleanup cases passed. Chromium's documented fake output stream is now explicit only in this synthetic fixture, restoring real WebAudio/Worklet scheduling independently of host speaker availability. The changed-condition five-case run passes; it does not prove hearing. Original failed receipts are retained, no product timers/rates/finality were weakened, and unchanged broad gates were not repeated. Reviews cleared the earlier deterministic functional source, while updated parser review, complete real application evidence and closeout remain pending; validation is not prematurely checked.

Independent parent Linux verification at functional `ea028b2880f5f79dcbbed350218c35738da6d1c6` passes all twelve frontend integrations (one signed controller, six native audio, five rendered), rebuilding all seven services. Both internal review axes and actual separate free Glyph review approve that source. [Draft PR #51](https://github.com/justin212407/Conversations/pull/51) contains inspected screenshots/recording; remote readback preceded temporary-media deletion. The functional-head hosted run remains billing-locked with zero executed steps and skipped frontend under the existing waiver. These additions record verified evidence only; actual Google/physical microphone acceptance and the final reviewed merge are still required before completion, #40 closure or unblocking #44/#45.

Actual application checks on 2026-12-04 exposed a private ASR parser conformance defect. The owner spoke a synthetic phrase in two sessions and confirmed hearing both actual Live replies. Exact drained acknowledgements matched the final 14/15 output frames, but both ASR requests failed with safe `provider_error`, leaving failed history rather than inventing completed-user authority. A separate bounded synthetic reproduction received HTTP 200, one STOP/model candidate and one valid transcript-JSON text part carrying documented opaque `thoughtSignature` metadata; offline removing only that metadata made the old parser accept. Native resource ownership joined successfully. This evidence does not indicate quota/auth failure, and hearing a provisional reply does not establish completed durable history.

This stage now includes a narrow production parser correction and native-HTTP regression: accept only an optional string `thoughtSignature` beside the single text part, discard it, and return only the strict bounded transcript. Malformed metadata, hidden thought/tool/content fields, multipart responses, blocking/non-STOP candidates and extra transcript JSON remain rejected without retry. Preserve response-size limits and all independent completion gates. The specification and completed predecessor plans stay unchanged. Complete live lifecycle acceptance, updated exact-source reviews/media and verified merge remain pending.

The native-HTTP regression failed on the old parser with fixed `provider_error` (one targeted case), then passed after allowing only the documented optional string metadata. The focused run reports 17 passing tests, including fifteen rejection subcases preserving malformed-type/content, terminal/schema and oversized-response failure with exactly one request. All 85 provider tests, provider build/typecheck and strict ESLint pass. Only the private parser, its provider tests and active acceptance evidence change; no browser/domain/storage contracts, dependency, specification, finality rule or completed plan changes. Updated independent reviews and corrected-source live application acceptance remain pending.

## Live-discovered heard-reply/transcription race

A later physical test heard short Ready/Blue pine replies, then spoke again or stopped before authoritative ASR finished. The first two user rows remained empty/interrupted; subsequent sessions correctly lacked the code in completed context. Actual logs show successful Live generation and one exact playback acknowledgement followed by cancellation of still-pending ASR, not a quota or session-expiry diagnosis. A private deterministic real-API fixture reproduces the same sequence in under a second: held ASR, audible sealed response, exact acknowledgement, Stop, then empty interrupted user history. Earlier controlled tests waited for all rows to finish and therefore did not cover this natural interaction.

Before implementation, the voice behavior specification now requires authoritative user persistence before any response audio/caption release. Keep Live generation concurrent but retain only bounded transient output until commit; release in order and emit response-end/start its acknowledgement deadline only after release is valid. Failure/new speech/Stop clears retained output and preserves existing epoch fences. No browser-generated transcript authority, relaxed finality, automatic retries, hidden recording or user-history rewrites. Add delayed-ASR/early-Live and Stop/new-speech/failure regressions at the real service seam, then verify the complete affected suites and review exact new source. Physical acceptance and closeout remain pending.

## Follow-ups

- Issue [#24](https://github.com/justin212407/Conversations/issues/24) — reassess blocked draft PR #44 after #40, retaining production security requirements.
- Issue [#25](https://github.com/justin212407/Conversations/issues/25) — reassess blocked draft PR #45 after #40 for remaining combined acceptance.
- Issue [#26](https://github.com/justin212407/Conversations/issues/26) — deployed security/cutover/release evidence.
