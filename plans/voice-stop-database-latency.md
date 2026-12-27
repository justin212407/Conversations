---
status: done
depends: [gemini-voice-acceptance]
specs: [specs/behaviors/gemini-voice.md]
issues: [80, 77]
pr: 81
---

# Plan: Reduce database round trips during voice Stop

## Scope

The December 28 physical test completed both voice replies and text
continuation. The two hosted shutdowns settled about 8.5 and 8.4 seconds after
server cleanup began. Remove database work that repeats a result the same
cleanup attempt has already confirmed. Start and reply latency remain tracked
under #80.

## Approach

1. Exercise normal voice termination through the real WebSocket, API and
   PostgreSQL store. Count ending transactions and terminal retry reads.
2. Reuse ending confirmation within the first successful cleanup attempt.
   Retain the explicit ending confirmation in recovery, where the original
   write may have failed. Return an immutable result from a terminal Stop
   transaction without a second read.
3. Verify the existing delayed cleanup, playback acknowledgement and failure
   regressions. Measure the reduced work on the same hosted route when the
   reviewed change is available.

## Validation

- [x] The clean shutdown regression fails on repeated database work before the
      fix and passes afterward.
- [x] Resource join failure still retains the admission fence, and storage
      recovery tolerates failure of the original ending write.
- [x] Existing timeout, expiry and exact-frame playback scenarios pass.
- [ ] Collect current review and CI evidence for the final patch.
- [ ] Compare hosted Stop timing and preserved durable completion against the
      baseline.

## Notes

The focused regression counted two ending transactions and one extra terminal
retry read on the baseline. The patched path uses one ending transaction in
each of the clean socket shutdown and terminal HTTP retry, with zero retry
reads. Recovery separately covers failure of the original ending write
before and after session expiry.

The PR body records the exact final review and CI evidence. Hosted timing
requires a deployment of the reviewed implementation.

## Follow-ups

- Issue [#80](https://github.com/justin212407/Conversations/issues/80) — compare
  hosted Stop timings and measure the separate Start and reply paths.
