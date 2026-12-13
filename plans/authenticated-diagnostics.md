---
status: done
depends: [private-operational-listeners]
specs:
  - specs/behaviors/authenticated-diagnostics.md
  - specs/behaviors/observability.md
issues: [70, 24, 26]
pr: 71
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

- [x] Specification/design accepted and defaults/private metric access preserved.
- [x] Safe bounded credential/endpoint config sends only explicit authorization
      to the intended receiver, without ambient headers or leaks.
- [x] Closed metric projection preserves the five names/labels, cumulative
      counters, reset identity and histogram sums/buckets/units.
- [x] Bounds and all lifecycle owners join within existing deadlines, including
      real collector DNS failure and healthy/disabled controls.
- [x] Collector 401/429/network/quota/oversize failures leave readiness/durable
      flow/inference unchanged and preserve privacy with bounded diagnostic loss.
- [x] Relevant service/browser/ownership gates and source-pinned receipts pass;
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

Rebased accepted design onto merged `main` (`cbfaecdfc95f7e6f98c39aef87a1354df40a4ffa`).
Functional head `0ba5579b3c495d27cd9b3ca83baf5219b6cff251` changes no production code after passing:

- `pnpm services:build`, `services:typecheck`, `services:lint`, `services:gate-lint` (0 errors/warnings in touched packages), `@conversations/service-runtime` 123/123 tests (explicit Basic/Bearer <=2048 ASCII, shared-origin enforcement, orphan/unused auth rejection, ambient header exclusion, 3xx cross-origin non-redirect, 401/429 body privacy, five-family OTLP projection/histograms/count+sum+bucket reset/restart/unknown-registry exclusion, 256 KiB / 2000-point caps, 1 in-flight + 1 replaceable pending, signal-specific TLS, shared lookup `peak <= 1`, dual-signal DNS-outage shutdown, disabled natural exit, and 0-I/O `flush: false` startup-failure cleanup across API/worker/realtime).
- Full native services suite (`da03ff4` baseline): 399/399; web 47/47 + lint + typecheck; Linux `services:gate-test`: 62/62.
- Full Linux gates on exact `0ba5579` (all `cleanup: true`): `services:regression` (`jaegerStages: 8`, `prometheusTargets: 3`, `diagnosticPrivacy: true`, `collectorOutagePreservesDomain: true`, `gracefulServiceExits: 3`), `services:shutdown-regression` (outage/healthy/disabled all `naturalApiExit: true`, `lookupChildrenAtExit: 0`, `healthySpans: 1`, `shippedLookupCases: 10`), and `workspace:regression --split-listeners` (`rendererFlows: 8`, `splitListeners: true`, `microphoneRequests: 0`).
- Hosted CI run `49149226590` on `0ba5579`: `dependencies` (`151192021915`), `foundation` (`151192022309`), and `frontend` (`151193815057`) all pass.
- Independent Spec/Standards reviews (`PASS` / `PASS`) and separate actual free Command Code `stealth/glyph-cluster:free` (`APPROVE`, `87213ms`, matching model start/end, `end_turn`, `toolEvents: 0`) approve functional `0ba5579`. Prior rejections on `da03ff4` and `7c82481` were resolved and preserved.
- Per SpecOps pre-merge closeout convention, this final pre-merge commit sets `status: done` and `pr: 71` while leaving the final publication/merge validation item unchecked because exact-head closeout reviews, hosted CI on the closeout SHA, and actual normal merge cannot be preclaimed before execution.
- Cloud/hosted acceptance (`#24`/`#26`: actual cloud OTLP entitlements, PromQL translation, ingestion, retention, and deployed security/observability receipts) and managed datastore public-TLS profile/loss-policy acceptance (`#64`) remain explicitly open and are not claimed by this local closeout.

## Follow-ups

Tracked as #24/#26 actual authenticated ingestion/private reachability/privacy/
retention/quota/PromQL/outage receipts. #64 retains managed datastore profile and
loss-policy acceptance; no trial-capacity workaround is adopted here.
