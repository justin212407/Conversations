---
status: done
depends: [voice-reply-ownership-latency, observability-voice-completion]
specs: [specs/behaviors/observability.md]
issues: [86, 77, 80]
pr: 89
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

- [x] Success creates both stages and links completion to the write span.
- [x] Provider timeout and cancellation skip the commit. Failed storage
      is distinguishable from successful ASR and no reply plays early.
- [x] Logs, traces and metrics remain bounded and omit private content.
- [x] The rendered workflow saves voice and text across Stop and reopening.

## Notes

The isolated API and service runtime suites passed 247 cases. The rendered
workflow checked two completed voice turns and a text continuation and
recorded both diagnostic children. The pull request records final
independent review and CI.

## Follow-ups

- [#77](https://github.com/justin212407/Conversations/issues/77) tracks the
  remaining hosted provider and readiness investigation.
- [#80](https://github.com/justin212407/Conversations/issues/80) tracks the
  matched hosted timing comparison.
