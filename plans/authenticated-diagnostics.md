---
status: in-progress
depends: [private-operational-listeners]
specs:
  - specs/behaviors/authenticated-diagnostics.md
  - specs/behaviors/observability.md
issues: [70, 24, 26]
---

# Plan: Export bounded diagnostics to authenticated receivers

## Scope

Implement optional explicit server-only Authorization and outbound closed OTLP
metrics inside the existing diagnostics lifecycle. Preserve private /metrics,
current application behavior and separate core services. Actual cloud target/
quotas/ingestion/PromQL and deployed acceptance remain external; managed datastore
trust/recovery adoption stays independent.

## Implements

- Authenticated diagnostics: credential/endpoint boundary, closed metric
  projection, bounded export and shared resource/shutdown ownership.
- Observability: existing privacy, trace identity/sampling, private operational
  access and readiness/outage/shutdown contracts.

## Approach

1. Review desired transport/privacy/metric/lifecycle behavior before code. Verify
   current pinned transport, metric registry and SDK serialization APIs.
2. Add safe optional server configuration, explicit Authorization and transport
   sharing without inheriting ambient OTLP headers or leaking data to DNS children.
3. Project only owned application metrics into supported OTLP, preserving names,
   units, histogram/counter/reset/label semantics. Keep existing counters/registry
   authoritative and private Prometheus endpoint behavior unchanged.
4. Bound serialization, snapshots, overlap and interval; join both signals and
   all lookup/agent/socket/timer ownership through existing diagnostics cleanup.
5. Verify actual receiver auth/OTLP conversion/privacy/failure and real healthy/
   disabled/DNS-outage lifecycle, plus relevant existing regressions. Document
   target configuration/limits separately from actual cloud acceptance.
6. Publish scoped media, exact independent/free-model/hosted checks and normal
   merge. Keep incremental implementation/operator records local-only.

## Validation

- [ ] Specification/design accepted and defaults/private metric access preserved.
- [ ] Safe bounded credential/endpoint config sends only explicit authorization
      to the intended receiver, without ambient headers or leaks.
- [ ] Closed metric projection preserves the five names/labels, cumulative
      counters, reset identity and histogram sums/buckets/units.
- [ ] Bounds and all lifecycle owners join within existing deadlines, including
      real collector DNS failure and healthy/disabled controls.
- [ ] Collector 401/429/network/quota/oversize failures leave readiness/durable
      flow/inference unchanged and preserve privacy with bounded diagnostic loss.
- [ ] Relevant service/browser/ownership gates and source-pinned receipts pass;
      cloud entitlements/PromQL/ingestion/deployed acceptance remain explicit.
- [ ] PR media, independent/free-model reviews and required exact-head checks
      gate normal merge and actual tracker completion.

## Risks / unknowns

- Metric aggregation/name translation must preserve existing PromQL rather than
  superficially serialize scrape text; actual selected receiver remains a probe.
- Optional metrics must share bounded DNS/socket/cleanup ownership without
  widening shutdown or making export a domain dependency.
- Grafana's actual owner account currently shows Cloud Free with capped usage and
  a temporary trial boost; no card/paid plan or runtime/token configuration exists.
  Free limits/retention and scoped write-only access need actual target receipts.

## Notes

Starts after merged PR #67 at ca86a8dc4ade5d08cb2994c9562ffd1a3ea8dbc6. Independent
frontend Clerk proxy PR #69 changes different source/docs; no code dependency on it.
No actual collector, authentication key, account data or environment is supplied
to this implementation worktree.

## Follow-ups

Tracked as #24/#26 actual authenticated ingestion/private reachability/privacy/
retention/quota/PromQL/outage receipts. #64 retains managed datastore profile and
loss-policy acceptance; no trial-capacity workaround is adopted here.
