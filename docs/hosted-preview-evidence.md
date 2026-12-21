# Hosted Slice 1 preview: evidence and release gaps

Evidence reconciled on **2026-12-21** for [#26](https://github.com/justin212407/Conversations/issues/26), [#24](https://github.com/justin212407/Conversations/issues/24), and parent [#15](https://github.com/justin212407/Conversations/issues/15).
The preview is a time-limited, cardless Railway Trial with a Vercel Hobby frontend and external Free datastores/diagnostics.
It is not an accepted permanent production deployment.

## Source and observation boundaries

| Source / date                                           | Verified scope                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `2d3ef413c645008113f3cd0ef646991a1c410074`, December 15 | Hosted rehearsal after PRs [#71](https://github.com/justin212407/Conversations/pull/71), [#72](https://github.com/justin212407/Conversations/pull/72) and [#73](https://github.com/justin212407/Conversations/pull/73): authenticated diagnostics, managed datastore TLS, standalone backend packaging and Clerk proxy issuer support. |
| `42eb50b5fa0d803c1fac99652089f6c01f58afd6`, December 16 | [PR #74](https://github.com/justin212407/Conversations/pull/74) realtime timeout/font corrections; realtime and web redeployed; final text/OAuth-entry/UI recording. This does not imply API/worker were rebuilt from this revision.                                                                                                   |
| December 16, after the recording                        | All three Railway deployments deliberately paused to preserve Trial credit; configuration and domains retained.                                                                                                                                                                                                                        |
| December 21, unauthenticated HTTP HEAD                  | Web `/sign-in` returned 200; API `/openapi.json` returned 404. These checks do not prove current provider billing state or backend health.                                                                                                                                                                                             |

December 21 read-only Railway API check: the existing workspace reports active
Trial status, 22 days remaining and no payment method. Each of the API, worker and
realtime service instances returns no latest deployment. Recurring Free activation
and its actual usage window remain unverified; nothing was resumed or changed.

Preview URL: <https://conversations-slice1.vercel.app>.
Authentication pages can remain available while the backend is paused; API and voice availability must not be inferred from a working sign-in screen.

## Completed hosted checks

The December 15 receipts cover the following bounded checks on the Trial preview:

- Clerk production `/__clerk` proxy; exact issuer and authorized frontend origin; authenticated API access; cross-owner conversation/ticket denial.
- Both public HTTPS/WSS hosts; foreign-Origin and one-use-ticket replay rejection; realtime delivery, heartbeats, text response, full reload, list/reopen, and sign-out.
- Public `/health/*`, `/metrics`, and `/internal/realtime/*` rejection, including spoofed forwarded headers; private Railway realtime-to-API authorization.
- Edge-log canaries before application traffic; later app/edge log scans excluding credentials, tickets, cookies and prompt/reply contents.
- All five closed application metric families across the three services, cumulative counter/rate and histogram queries, cross-service text tracing, and a voice failure trace. A voice trace is not evidence of a completed voice conversation.
- Worker OTLP authentication failure left readiness available; restoring the write-only credential resumed metric export without leaking the credential.
- Independent realtime/worker/API restarts retained PostgreSQL history; realtime reconnected with a fresh ticket, and worker message/operation counts showed no duplicate inference.
- PostgreSQL 18.7 dump/restore into an isolated disposable database: all nine application tables, six migrations, row counts and message hash matched; the disposable database and dump were removed.

The adopted [managed datastore profile](../specs/behaviors/managed-datastore-profile.md) retains strict PostgreSQL CA/hostname verification, separate migration/runtime privileges, strict Valkey TLS, and PostgreSQL ticket-consumption authority.
Valkey snapshots do not guarantee zero loss or a fixed recovery-point objective.

## Voice result: partial failure, not release acceptance

The December 15 probe used synthetic 16 kHz PCM, not the laptop microphone.
Voice-session/ticket admission and WebSocket control framing worked, and provider work appeared in diagnostics.
The recorded result was `provider_error` / session `failed`: **zero output audio frames/bytes and no playback-drain acknowledgement**.
The transcription provider returned `503 UNAVAILABLE`; `/end` remained idempotent with HTTP 200.

This verifies admission and a visible failure path.
It does not verify hearing, completed durable user/assistant voice messages, or a new hosted voice session recovering prior context.
The next voice acceptance run must complete those steps, including reload/list/reopen and a fresh-session context question, on the reviewed deployed candidate.
The owner must separately confirm physical microphone input and audible replies.

## December 16 recording (unchanged historical media)

The [PR #74 media comment](https://github.com/justin212407/Conversations/pull/74#issuecomment-7816418996) contains the final recording and screenshots.
It shows Google authorization reaching Google's sign-in screen with a configured client, followed by the authenticated workspace text/reload/sign-out checks and the corrected font.
The recording does not show completion of the owner's Google login, physical voice, or a permanent hosting plan.
The authenticated workspace portion used a synthetic Clerk test identity; it is separate from the Google authorization-entry check.
Google OAuth was configured in Testing with the owner allowlisted; unrestricted public Google signup is not claimed.

![Hosted workspace text reply after PR #74](https://github.com/user-attachments/assets/ffd7cbd3-6d8f-4d4e-8aa9-e85d4f3e42d0)

December 16 hosted text/OAuth-entry recording (original upload):

https://github.com/user-attachments/assets/39a3a5c2-d996-4765-a667-05d09c2a1745

## Hosting capacity and remaining acceptance

The longer December 16 usage window measured about 0.302 GB combined RAM and 0.0258 vCPU, with polling/export traffic.
Its 30-day extrapolation was **$4.70**: about $3.02 RAM, $0.52 CPU and $1.17 egress (rounding explains the cent difference).
This is an estimate from a short historical window, not a bill or guaranteed future price.
The original comparison against a $1 recurring allowance was stale: the [current Free documentation](https://docs.railway.com/pricing/free-plan) and [December 4 changelog](https://railway.com/changelog/2026-12-04-free-plan-5-dollars), checked December 21, state **$5 recurring monthly credit without a card**.
The $4.70 forecast may fit with only about $0.30 headroom; that short-window estimate does not prove sustained capacity or actual project entitlement.
Actual project entitlement, natural Trial expiry/manual Free selection, redeploy and sustained workload fit remain unverified; the forecast alone cannot establish permanent capacity.

Remaining release work is:

1. Prove an accepted sustainable $0/no-card deployment route, with actual capacity, networking, lifecycle and quota evidence. If retaining Railway, verify actual Free activation, sustained usage/cap behavior, and the Free-selected region's latency/private networking; Trial placement is not a Free-region guarantee. Any architecture/availability change requires an explicit reviewed contract change.
2. Complete durable hosted voice, physical microphone/hearing, reload/reconnect and fresh-session context acceptance.
3. Publish/review the selected target configuration and [operational procedures](hosted-preview-operations.md); reconcile the final candidate's security, diagnostics, retention and recovery evidence.
4. Finish the hosting research draft and close #24/#26 only against their criteria, then reconcile #15. Existing Convex data remain untouched.

The private operator receipts are retained locally; they are not repository attachments or prerequisites for ordinary local development.
The [hosting report](free-hosting-options.md), rehearsal comments on [#24](https://github.com/justin212407/Conversations/issues/24) and [#26](https://github.com/justin212407/Conversations/issues/26), and source-linked PRs provide the public record without publishing credentials or raw operator captures.
