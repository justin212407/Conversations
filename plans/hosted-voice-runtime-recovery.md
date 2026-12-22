---
status: in-progress
depends:
  [
    gemini-voice-acceptance,
    authenticated-diagnostics,
    managed-datastore-profile,
    preview-packaging,
  ]
specs:
  - specs/behaviors/gemini-voice.md
  - specs/behaviors/observability.md
  - specs/behaviors/managed-datastore-profile.md
issues: [77, 26, 24]
---

# Plan: Resolve the hosted voice runtime failure

## Scope

Classify and fix the December 22 deployed voice failure under the existing
voice, persistence, cancellation and diagnostics contracts. Backend baseline
is b9df198; the dated web artifact is 42eb50b5. Keep the strict no-payment
constraint, existing owner history and Convex data untouched. This does not
complete recurring-Free hosting or the owner's physical audio acceptance.

## Implements

- Actual hosted voice reaches authoritative completed user and assistant rows,
  preserves them across reload/reopen and supplies them to a fresh voice session.
- Bounded provider and resolver work retains ownership through cancellation
  and observed child/socket termination; diagnostic exports remain optional.
- Managed datastore admission and recovery retain strict TLS, runtime privilege,
  operation fencing and source-matched migration hashes.

## Approach

1. Preserve all failed rehearsal receipts, separating pre-inference driver
   readiness/timing failures from the accepted-activity runtime failure.
2. Capture redacted current request/provider/lookup/close outcomes. Verify
   credentials and setup interoperability without exposing keys or replaying
   inference. The deployed key matches the verified local key and a local
   setup-only Live handshake is accepted.
3. Reproduce the suspected resolver startup/deadline interaction in an isolated
   Linux runtime with owned containers, controlled CPU/memory and no cloud
   credentials. Compare native OS resolution and shipped bounded resolution.
   Treat the 600 ms budget / approximately 650 ms failure match as a hypothesis.
4. Classify snapshot 503 and close/finalization behavior independently. Correct
   the private observer's transient read handling and Stop-before-delete cleanup
   without retrying provider inference or hiding failed attempts.
5. Change only the demonstrated implementation or configuration defect. Keep
   current deadlines and assertions; any intentional contract change requires
   a preceding spec amendment and independent review. Preserve actual OS/NSS
   behavior, secret isolation and joined cancellation/shutdown.
6. Run appropriate regressions and independent specification/standards plus
   separate free-model review. Merge source changes normally after current CI.
7. In a guarded cardless preview, verify generated-input UI voice, Stop, full
   reload/list/reopen, new-session recall and text continuation. Record exact
   source/artifact mapping and honest screenshot/screencast evidence. Dispose
   owned media/identities and pause all owned backend deployments afterward.

## Validation

- [x] Real owner Google/Clerk sign-in and authenticated account/list reads pass.
- [x] Current provider failure, snapshot 503 and bounded close failure are
      retained without claiming completed hosted voice or physical hearing.
- [x] Deployed key equality and local setup-only Live acceptance are verified
      without key output or provider/configuration changes.
- [x] A real voice API/DB regression reproduces the lost Stop settlement after a
      delayed ownership check. The fix preserves the bounded 503, the pending
      admission fence, and both completed messages, then settles with the
      original work's completion proof. A repeated Stop reads the final state.
- [ ] Hosted provider setup intermittency and independent readiness failures are
      classified. Current evidence does not establish a resolver root cause.
- [ ] Any necessary fix preserves ownership, privacy, timing, at-most-once
      inference and existing stored data, with meaningful targeted regression.
- [ ] Required current checks and independent/free-model reviews pass.
- [ ] Hosted rehearsal yields six ordered completed messages, two completed
      voice activities with context cutoffs 0/2 and exact positive frame acks;
      reload/reopen preserves identities and text recalls the same test code.
- [ ] Stop preserves a valid exact playback acknowledgement received before
      shutdown, even when persistence crosses into `ending`. Genuinely
      unfinished or stale playback stays interrupted. Verify a fresh owner
      microphone and speaker run with completed assistant rows.
- [ ] All temporary identities, generated tracks, run-owned resources and
      deployments are cleaned up or explicitly retained with bounded ownership.

## Risks / unknowns

- A setup-only local handshake does not prove the same cloud network or load.
- Snapshot 503 and provider failure may have separate causes.
- The shared 600 ms resolver also serves diagnostics; a blanket timeout increase
  or bypass of host/credential verification is outside this plan.
- Railway recurring-Free activation and sustained usage remain release gates.

## Notes

Issue #77 retains the actual December 22 failure timings and scope. Earlier
pre-inference driver failures are preserved. SSH diagnostics stopped at host
identity verification; no verification was disabled or new key/grant created.

The diagnostic preview completed both generated voice turns and recalled the test code after reload and reopen. The second Stop hit the two-second cleanup wait, returned 503 and left the session in `ending` despite completed audio activities. This adds a specific recovery requirement: retain actual late cleanup proof and let the existing sweep finalize the session once proven safe. Preserve the bounded Stop wait, provider failure handling and terminal database fencing. Add a regression at the API and database boundary for an access check that outlasts the Stop wait.

The earlier sporadic provider setup failures and readiness 503s remain separate. The quiet API container resolved DNS and completed Gemini setup. The diagnostic preview did not reproduce an upstream setup failure, so no resolver deadline change is justified by it.

The December 23 owner reported hearing both replies before stopping. Both
user transcripts and the text exchange completed. Both saved assistant voice
rows were interrupted with no playback acknowledgement. The real API and
PostgreSQL regression reproduces that stored state by pausing an in-flight
exact playback acknowledgement, then closing the audio socket and issuing
Stop. The current application fences that write as soon as the session enters
`ending`. Preserve the admitted acknowledgement through the bounded join and
retain the original owner and activity guards. This reproduces a mechanism for
the observed result. The hosted logs did not record receipt of either acknowledgement.

## Follow-ups

Complete #26 deployed lifecycle/hosting and #24 final production evidence,
then reconcile #15. Owner physical microphone/hearing remains separately
required even if the generated-input rehearsal succeeds.
