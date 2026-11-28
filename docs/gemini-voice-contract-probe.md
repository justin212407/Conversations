# Gemini voice contract capability proof

Observed 2026-11-28 against the existing verified Free Tier project. This is an operator-level protocol proof, not implemented application voice, PostgreSQL persistence or actual microphone/speaker acceptance.

## Account and zero-spend gate

The current configured credential fingerprint matches the earlier exact full-key attribution. Its signed-in AI Studio key row still maps to the same exact project and shows Free Tier. Selecting that project in the expanded rate table shows Flash-Lite 15 RPM / 250K TPM / 500 RPD and Live 65K TPM with Unlimited RPM/RPD labels. Those are observed account-specific limits and 28-day usage/peak displays, not guaranteed remaining capacity. The billing page currently reports no billing account.

Before inference, the private runner validated the recent exact-key/project gate and fixed models/origins. No key, environment, account, provider-resource or billing configuration changed. No retry, tools, paid fallback, microphone or recording was used. Locally synthesized speech fixtures remain private.

## Serialized contract scenarios

One bounded run made two `gemini-3.5-flash-lite` unary audio-transcription requests and opened two directly owned `gemini-3.8-live` sockets. It completed in 17.868 seconds. Both ASR responses contained one validated JSON transcript and a single STOP candidate; the synthetic questions were recognized as spoken. Transcription took 2.737 seconds and 2.002 seconds in this run.

The Live requests authenticate with the private `x-goog-api-key` header, not a key-bearing socket URL. Setup carries `historyConfig.initialHistoryInClientContent: true`, AUDIO response modality, transcription options and disabled automatic provider VAD. Initial client-content history ends with `turnComplete: true` before manual current audio. The pinned SDK's missing connect-config field is therefore not involved.

| Scenario                 | Actual observation                                                                                                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seeded prior history     | Two role-bearing synthetic prior messages seeded the arbitrary project code; the spoken question received output transcription/audio recalling that code. 159,360 bytes of 24kHz mono PCM returned.       |
| Empty prior history      | An empty history array with explicit end-of-history was accepted. The spoken request received the expected ready response and 37,440 PCM bytes.                                                           |
| No seed-triggered output | Neither scenario produced audio/output transcription during the 250ms observation before current input. This bounded observation supplements the documented mode; it is not an invented timing guarantee. |
| Cleanup                  | Both sockets emitted close 1000 and the process exited naturally. No call, listener or inference retry was retained.                                                                                      |

## Concurrent native audio and authoritative transcription

A distinct bounded pipeline run made one ASR request and opened one Live socket, completing in 7.701 seconds. Native PCM was streamed while capturing the fixture. At input end, the unary transcription ran alongside the native response. The server received its first output audio 536ms after input ended, before ASR completed at1,587ms. The reply recalled the seeded code and yielded 149,760 PCM bytes. The socket closed1000.

This demonstrates that the two provider paths can progress concurrently; it does not establish an application/browser latency percentile. The design may play provisional audio before ASR completes, but the [application contract](../specs/behaviors/gemini-voice.md) requires committed authoritative user text before normal assistant history completion. If ASR fails, already played audio does not authorize guessed final history.

Across both distinct runs: three ASR requests, three Live connections, three clean close 1000 events, zero retries and 25.569 seconds total. Received PCM length/rate/format checks and nonzero sample-energy checks pass. Captures, gate, scripts, transcripts, headers and audio stay in restricted private storage outside Git; no secret/project identifier or raw error is in this report.

## Limits and remaining proof

STOP establishes request terminality, not perfect recognition. Native input transcripts remain unordered and cannot become completed user history by timeout. The private proof did not exercise application tickets, operation/activity receipts, PostgreSQL/outbox transactions, interruption during overlapping ASR, restart, browser playout acknowledgement, owner microphone or production deployment. Direct socket setup cancellation and hostile/mixed event handling still require adapter tests.

The earlier [provider probe](gemini-live-probe.md) remains a frozen historical capability result. This proof validates the new [transcript contract](gemini-live-transcript-contract.md) and explicit history path. The planned [persistence](../plans/gemini-voice-persistence.md), [provider](../plans/gemini-voice-provider.md), [relay](../plans/gemini-voice-relay.md), [workspace](../plans/gemini-voice-workspace.md) and [acceptance](../plans/gemini-voice-acceptance.md) stages still have to implement and verify the real feature. #40 and blocked draft PRs #44/#45 remain incomplete/unmerged.

Primary contracts: [audio understanding](https://aistudio.google.com/docs/audio), [initial history](https://aistudio.google.com/api-reference/live#HistoryConfig), [Live event semantics](https://aistudio.google.com/api-reference/live#BidiGenerateContentServerContent), [pricing](https://aistudio.google.com/docs/pricing), [project quotas](https://aistudio.google.com/docs/rate-limits).
