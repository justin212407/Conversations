# Hosted Slice 1 preview: evidence and release gaps

Evidence through **2026-12-29 IST** for [#26](https://github.com/justin212407/Conversations/issues/26), [#24](https://github.com/justin212407/Conversations/issues/24), and parent [#15](https://github.com/justin212407/Conversations/issues/15).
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

The December 22 bounded voice rehearsal deployed all three backends from
`aa69e948c9d4d8e90113901b43e02246f22ebfbb` with the existing `42eb50b5` web
artifact. The rollout used the cardless Trial. It ended with all three backend
deployments paused again. [PR #78](https://github.com/justin212407/Conversations/pull/78)
merged the tested fix at `57886fb` after the dependency, foundation and frontend
checks passed.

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

## Hosted voice results

The December 15 probe used synthetic 16 kHz PCM, not the laptop microphone.
Voice-session/ticket admission and WebSocket control framing worked, and provider work appeared in diagnostics.
The recorded result was `provider_error` / session `failed`: **zero output audio frames/bytes and no playback-drain acknowledgement**.
The transcription provider returned `503 UNAVAILABLE`; `/end` remained idempotent with HTTP 200.

The December 22 reviewed candidate used generated microphone input in an
isolated, authenticated browser. It created a conversation, saved a voice turn,
stopped, reloaded, reopened from the list and recalled the code in a fresh voice
session. Both Stops completed, then a typed question recalled the same code.
The six completed rows kept their sequence, identities and content through the
flow. The two completed activities used context cutoffs 0 and 2. Their positive
playback acknowledgements exactly matched the final frames, 10/10 and 15/15.
The backend recorded successful generation, transcription, playback and Stop
for both turns. The synthetic conversation and identity were cleaned up. A
screenshot and silent screencast are embedded in the [PR #78 description](https://github.com/justin212407/Conversations/pull/78).

The successful run used the actual Gemini Free Tier configuration. Brief API
and worker readiness 503s still recovered during that window. An earlier run
reproduced intermittent provider unavailability despite valid model
configuration. Those failures remain tracked in [#77](https://github.com/justin212407/Conversations/issues/77).

In the December 23 owner test, the microphone and speaker path worked and the
fresh session and typed reply both recalled the test code. Both assistant voice
rows saved as interrupted without a playback acknowledgement. The Stop race
regression reproduced that durable state by holding a received exact
acknowledgement during shutdown. [Issue #77](https://github.com/justin212407/Conversations/issues/77)

After the fix, the reviewed backend `234fe002416ce06dc96014765ff92ca59917a28a`
with web `42eb50b5` passed both generated voice turns with Stop triggered
immediately after each acknowledgement send. PostgreSQL retained six ordered
completed rows, with exact final-frame acknowledgements 11/11 and 14/14.
Reload, list/reopen, new-session recall and text continuation passed. Three
Stop requests returned 503 while shutdown was pending. Both sessions settled
and the replies remained completed. The synthetic conversation and account
were cleaned up and the preview was paused. [PR #79 and hosted recording](https://github.com/justin212407/Conversations/pull/79)

A later owner window reached Connected and enabled Start voice. It expired
before the fresh conversation recorded a turn.

## December 28 and 29 preview receipts

### Physical voice retest

On December 28, the owner used the microphone and speakers with backend
`234fe002416ce06dc96014765ff92ca59917a28a` and web
`42eb50b5fa0d803c1fac99652089f6c01f58afd6`. Two voice turns and the text
continuation retained the test context after Stop, reload and reopening. The
six ordered PostgreSQL messages were completed, and the playback acknowledgements
matched both final frame counts at 10/10 and 29/29 with context cutoffs 0 and 2.
The owner reported 5–10 seconds of delay at Start, reply and Stop. The successful
conversation settled after temporary Stop 503s. A separate attempted first reply
saved as interrupted without a playback acknowledgement. The preview returned to
paused. [Physical retest](https://github.com/justin212407/Conversations/issues/77) · [Latency follow-up](https://github.com/justin212407/Conversations/issues/80)

### Grafana Cloud Free

On December 29, the authenticated Grafana portal showed Cloud Free with its
base usage caps active. After a transient
datasource 503, the check returned five recent traces, three previously verified
December 15 traces, and samples from all five application metric families. The
sampled metric labels contained zero restricted keys. Railway stayed paused.
Grafana publishes 14 days of retention, 10,000 monthly active metric series and
50 GB of trace ingestion per month. The selected traces confirm continued access
after the boost. [Observed entitlement](https://github.com/justin212407/Conversations/issues/24) · [Free tier](https://grafana.com/products/cloud/free-tier/) · [Metrics](https://grafana.com/products/cloud/metrics/) · [Traces](https://grafana.com/products/cloud/traces/)

### Hosted latency diagnostic

The December 29 bounded diagnostic used backend
`ce2b8376f57042352d0666132068b0497a31f692` with the same web artifact and
generated microphone input. One Start reached Listening in 11.47 seconds. The
session admission and audio-ticket HTTP spans took 3,145 ms and 2,471 ms.
Gemini Live generated a reply in 4,977 ms. The separate ASR operation reached its
existing 15-second deadline before the authoritative user transcript could be
committed, so the playback gate stayed closed. The app's cleanup completed in
1,154 ms, and the three backend services were paused after synthetic fixture
cleanup.

The reviewed baseline committed one generated voice turn and its playback
acknowledgement. The observer missed its Stop timestamp. The matched
hosted comparison and the attribution of the ASR wait to connection setup,
transport or provider response remain open. Grafana returned 16 selected traces
across both runs with zero restricted attribute names. The controlled work-count
and timing improvements have separate recorded scope. [Stop PR #81](https://github.com/justin212407/Conversations/pull/81) · [Start PR #83](https://github.com/justin212407/Conversations/pull/83) · [Reply PR #85](https://github.com/justin212407/Conversations/pull/85) · [Hosted timing #80](https://github.com/justin212407/Conversations/issues/80) · [ASR investigation #77](https://github.com/justin212407/Conversations/issues/77)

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
2. Classify the intermittent hosted provider and readiness failures and complete the matched Start, reply and Stop measurement. Verify the full lifecycle on the accepted release candidate. [Hosted runtime #77](https://github.com/justin212407/Conversations/issues/77) · [Timing #80](https://github.com/justin212407/Conversations/issues/80)
3. Review the selected target configuration and reconcile final security, diagnostics, retention and recovery evidence. Use the [operational procedures](hosted-preview-operations.md) and the [December 29 Grafana verification](#grafana-cloud-free).
4. Close #24 and #26 against the final receipts, then reconcile #15. Existing Convex data remain untouched.

The private operator receipts are retained locally; they are not repository attachments or prerequisites for ordinary local development.
The [hosting report](free-hosting-options.md), rehearsal comments on [#24](https://github.com/justin212407/Conversations/issues/24) and [#26](https://github.com/justin212407/Conversations/issues/26), and source-linked PRs provide the public record without publishing credentials or raw operator captures.
