---
status: done
depends: [voice-start-ticket-latency]
specs: [specs/behaviors/gemini-voice.md]
issues: [84, 80]
pr: 85
---

# Reduce database waiting before voice playback

## Scope

Read the database clock and durable operation during one owned-session
check. That check is on the path before end-of-speech reaches both
providers and before the authoritative user transcript can release audio.
Gemini timing and the hosted comparison remain under #80.

## Approach

1. Exercise real PostgreSQL activity writes and count the statements needed
   for the clock and running-operation checks.
2. Keep the conversation lock and existing database-clock bounds. Reuse
   one query to verify the operation and sample that clock.
3. Verify timeout, expiry, receipt and playback-after-Stop coverage.
   Compare the actual rendered reply stage with a controlled delay per
   owned-operation read.

## Validation

- [x] Clock and ownership statement counts reproduce the extra round trip
      and pass with the combined read.
- [x] Backend tests preserve durable owner, receipt, Stop, playback deadline
      and commit-before-audio behavior.
- [x] A controlled browser comparison records the end-to-first-audio change
      while preserving completed transcripts.

## Notes

PostgreSQL tests counted two reads before the change and one afterward per
activity operation. With a 180 ms delay injected into each scoped read,
median browser time to first scheduled audio fell from 744 ms to 384 ms.
The pull request records review and CI for the final revision.

## Follow-ups

- [#80](https://github.com/justin212407/Conversations/issues/80) tracks
  hosted timing and provider latency.
