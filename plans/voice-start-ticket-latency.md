---
status: in-progress
depends: [voice-stop-database-latency]
specs: [specs/behaviors/gemini-voice.md]
issues: [82, 80]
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
