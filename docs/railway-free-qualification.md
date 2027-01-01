# Railway Free release qualification

**Status: Awaiting actual Free activation.** Use this record with the
[Free transition runbook](hosted-preview-operations.md#railway-free-transition).
Record timestamps, source revisions, and redacted results. Keep secret values,
raw credentials, and conversation content out of the record and linked evidence.

Tracks [Railway Free qualification #90](https://github.com/justin212407/Conversations/issues/90),
[release cutover #26](https://github.com/justin212407/Conversations/issues/26), and
[production observability #24](https://github.com/justin212407/Conversations/issues/24).

## Historical Trial checkpoint

The read-only check at `2027-01-01T17:39:52Z` showed an active Trial with 11 days
remaining, $4.80 displayed credit, no payment method, and API, worker, and
realtime paused. The repository reference at the check was
[`d820af8e0aeb56aad936f3bede48b65939488ae4`](https://github.com/justin212407/Conversations/commit/d820af8e0aeb56aad936f3bede48b65939488ae4).
The [dated Trial evidence](hosted-preview-evidence.md) lists the actual backend
and web revisions used for prior rehearsals. The sections below record a separate
Free deployment.

## Entitlement and candidate

Fill each row when its evidence becomes available. Railway documents recurring
$5 Free usage credit, service stop at exhaustion, and selecting Free before
redeploying after Trial. Record the observed workspace plan and the applicable
policy separately. Use normal usage to observe cap behavior where available.
Keep credit exhaustion out of the rehearsal. [Railway Free plan](https://docs.railway.com/pricing/free-plan#trial)

| Record                                                                                                             | Observed result or evidence |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| Observation time (UTC), Trial ended, effective workspace plan and payment method status                            | Pending                     |
| Recurring credit, billing cycle and usage cutoff, with account evidence and dated provider policy                  | Pending                     |
| Exact reviewed Git revisions, deployed artifact or deployment IDs for API, worker, realtime and web, and CI result | Pending                     |
| Successful one-off migration and matching schema/migration hashes before service admission                         | Pending                     |
| Per-service region, replica count, resource limits, and previous schema-compatible revision                        | Pending                     |

## Operating fit within recurring credit

Record the measured window, operating schedule and workload. Include idle
polling, diagnostics, open connections, normal voice/text traffic, egress, and the
expected effect of restarts and bursts. Use provider usage data for CPU, memory,
egress and any volume storage. Keep the pause or stop procedure available during
measurement. Record cold and warm results separately and include bounded timeout
or failure receipts. [Railway serverless behavior](https://docs.railway.com/deployments/serverless)
· [Trial capacity research](free-hosting-options.md)

| Record                                                                                                   | Observed result or evidence |
| -------------------------------------------------------------------------------------------------------- | --------------------------- |
| Sample window and schedule, representative workload, cold and warm readiness and request outcomes        | Pending                     |
| Measured cost and usage by service and resource, plus external Free plan usage and quota evidence        | Pending                     |
| Projected total for the billing cycle, remaining credit and headroom, and projection assumptions or gaps | Pending                     |
| Intended operating schedule supported within the verified allowance, or limit that prevented acceptance  | Pending                     |

## Deployed acceptance and recovery

Apply the [explicit rollout procedure](hosted-preview-operations.md#explicit-migration-and-rollout),
[production security and observability checks](observability.md#production-security-and-observability-acceptance),
and [restart and recovery procedure](hosted-preview-operations.md#restart-rollback-and-recovery)
to the exact candidate. Use scoped identities and isolated recovery fixtures. If
rollback is needed, verify current credential references before resuming traffic.

| Record                                                                                                                                | Observed result or evidence |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Private realtime-to-API reachability, outbound datastore TLS and Gemini Free access, public HTTPS/WSS, and private listener isolation | Pending                     |
| Per-service secret references and role boundaries, Clerk/Origin/account checks, and safe diagnostics                                  | Pending                     |
| Deployed voice and text lifecycle, durable ordered history, exact playback acknowledgement, and reopen/reconnect with context         | Pending                     |
| Bounded drain, compatible rollback, isolated PostgreSQL restore, and expected Valkey recovery                                         | Pending                     |
| Final evidence links, unresolved findings, and reviewer decision with updated issue status                                            | Pending                     |
