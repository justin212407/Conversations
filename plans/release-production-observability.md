---
status: planned
depends: [observability-voice-completion, lifecycle-voice-completion]
specs:
  - specs/behaviors/observability.md
  - specs/architecture.md
awaits:
  - "An accepted sustainable no-payment release candidate and completed deployed voice evidence; the authorized Trial rehearsal provides partial security/diagnostic receipts only."
issues: [24, 26]
---

# Plan: Verify deployed observability and security

## Scope

Use the completed local diagnostics to verify the two remaining production criteria of #24 alongside #26 deployment.
The read-only audit baseline is the [source-pinned readiness report](../docs/production-observability-readiness.md), produced by the separately requested read-only GPT-6.1 Sol CLI.
The operator checklists and redacted receipt templates live in the [production security and observability acceptance runbook](../docs/observability.md#production-security-and-observability-acceptance).
This plan does not add instrumentation, change runtime behavior or claim deployed acceptance.

## Approach

1. Agree the candidate revision/artifacts, endpoint/reachability map, TLS/private exceptions, ingress redaction, secret references, operator access and retention policy using the [production security and observability acceptance runbook](../docs/observability.md#production-security-and-observability-acceptance).
2. Coordinate deployment under #26; its execution supplies the environment needed for #24 verification.
3. Verify public HTTPS and both WSS routes, exact origins, authorization, private transport and external log/secret boundaries on that environment.
4. Verify authenticated metrics, collector access/retention, text/voice correlation, controlled outage, bounded shutdown and durable restart/recovery.
5. Record redacted source-pinned receipts and reconcile #24 before the final #26/#15 release closure.
   Historical local checks remain separately identified.

## Validation

- [x] Actual separate read-only CLI investigation completed and report is saved with source-pinned references.
- [x] Required production checks are separated from completed local instrumentation and no circular dependency on #24 closure is introduced.
- [ ] Deployment inputs, private boundaries, secret references, ingress redaction and operational retention/restore policy are documented for an actual candidate.
- [ ] Public HTTPS/WSS, origin/account/ticket enforcement and private network/secret-store behavior pass on the deployed candidate.
- [ ] Metrics/collector access, diagnostic privacy, outage, shutdown and text/voice recovery evidence pass on that candidate.
- [ ] Reviewed production receipts satisfy both remaining #24 criteria and link into #26 final acceptance.

## Notes

Reconciliation, 2026-12-21: the December 15 Trial rehearsal verified public/private
listeners, Origin/account/ticket boundaries, ingress/app redaction, five metric
families, text tracing, voice failure tracing and OTLP outage/recovery. Those
source-pinned [preview receipts](../docs/hosted-preview-evidence.md) also record
the subsequent December 22 hosted voice and text successes with generated
microphone input. The December 28 owner test confirmed physical audio, and the
December 29 Grafana check verified Cloud Free and scoped trace/metric access
after the temporary boost. Match the security and operational checks with
application and collector evidence on the accepted candidate once recurring
hosting is qualified. The original investigation below is historical. [Dated preview receipts](../docs/hosted-preview-evidence.md#december-28-and-29-preview-receipts)

Base `39757767249e574fd7ba4ca3e25afaec3f209126`.
CLI performed source reads only, with no builds, tests, Docker, provider calls, credentials, cloud operations or file edits.
Parent transcribed the report and authored this plan afterward.
No PR field or done status is claimed.
Existing Convex data and runtime settings remain untouched; strict zero expenditure remains required.

## Follow-ups

Tracked as #24 production security/observability and #26 deployment/release evidence; epic #15 stays open.
