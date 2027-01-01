---
status: in-progress
depends: [lifecycle-voice-completion, voice-transcription-stage-diagnostics]
specs:
  [specs/behaviors/observability.md, specs/behaviors/conversation-lifecycle.md]
issues: [92, 77, 80]
---

# Measure the rendered generated-voice lifecycle

## Scope

Add a local benchmark that exercises the rendered workspace and owned
durable voice operations with synthetic input. Hosted failure classification
and matched release timing stay in #77 and #80.

## Approach

1. Record the user's Start and Stop clicks and the rendered readiness
   boundaries in the existing browser fixture.
2. Observe the audio socket's end-of-speech signal and the first successfully
   scheduled audio source. Emit timing-only receipts even when an attempt ends
   before playback or Stop can be measured.
3. Validate exact playback acknowledgements and the same completed history
   after reopening and continuing by voice and text.

## Validation

- [ ] Measure Start to Listening, speech-end to first scheduled audio, and
      Stop to enabled Start with no active operation for two sessions.
- [ ] Confirm both exact playback acknowledgements and six completed voice
      and text messages across reload and reopening.
- [ ] Preserve available timing on transcription failure without exporting
      content or credentials.
- [ ] Embed the rendered fixture screenshot and silent walkthrough in the PR.
