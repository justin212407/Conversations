---
status: in-progress
depends: [voice-reply-ownership-latency, observability-voice-completion]
specs: [specs/behaviors/observability.md]
issues: [86, 77, 80]
---

# Time the ASR attempt and authoritative transcript write separately

## Scope

Add separate diagnostic stages inside the existing voice transcription
aggregate. The stages support hosted latency investigation with local
evidence for execution, privacy and causal trace behavior.

## Approach

1. Exercise the existing audio socket and telemetry pipeline with a
   successful answer, a provider timeout and a failed durable write.
2. Record the single provider attempt and authoritative commit under
   the existing aggregate. Take the persisted event context from the
   actual write span.
3. Check the exported logs, spans and counters, including cancellation
   and disabled tracing, and record the rendered workflow.

## Validation

- [ ] Success creates both stages and links completion to the write span.
- [ ] Provider timeout and cancellation skip the commit. Failed storage
      is distinguishable from successful ASR and no reply plays early.
- [ ] Logs, traces and metrics remain bounded and omit private content.
- [ ] The rendered workflow saves voice and text across Stop and reopening.
