---
status: done
depends: [voice-stop-database-latency]
specs: [specs/behaviors/gemini-voice.md]
issues: [82, 80]
pr: 83
---

# Reduce repeated account provisioning on Start voice

## Scope

Remove the second account upsert from the audio-ticket request. The separate
admission request, microphone permission and audio socket claim still occur
before Listening. Hosted startup timing and reply latency remain under #80.

## Approach

1. Count account provisions through the normal audio-ticket endpoint.
2. Pass the server-provisioned account from the authenticated route to the
   issuer. Match its subject against the verified bearer session and retain
   the same Origin, expiry, scoped persistence and one-time ticket checks.
3. Re-run ownership, expiry and replay checks. Compare click-to-Listening in
   the same browser fixture under an identical per-upsert delay.

## Validation

- [x] Red/green route regression shows two provisions before and one after.
- [x] Audio socket attaches to the right owner with no provider calls before
      speech. Existing authorization, expiry and ticket replay checks pass.
- [x] Controlled browser comparison captures the removed wait.
- [ ] Review and CI pass at the final revision.

## Notes

The route regression counted two account provisions on the baseline and one
after the change. With the same 300 ms delay injected in each audio-ticket
account provision, the median request fell from 613 ms to 311 ms and the
median rendered click-to-Listening fell from 731 ms to 420 ms. The final
review and CI receipts are recorded in the PR.

## Follow-ups

- Issue [#80](https://github.com/justin212407/Conversations/issues/80) — verify
  hosted Start and Stop timings and measure the reply stages.
