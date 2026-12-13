# Authenticated outbound diagnostics

Optional server-owned trace/metric export can use an authenticated HTTPS receiver
without exposing private operational ports or adding a deployed collector
service. It preserves the [diagnostic privacy and production transport
contract](observability.md), one runtime telemetry owner and existing local
collector/no-exporter behavior. It does not select a cloud provider or accept a
deployed target from source tests.

## Credential and endpoint boundary

Only explicit server configuration supplies diagnostic Authorization. Support
Basic or Bearer credentials with bounded ASCII shape, no surrounding/embedded
control characters and at most 2048 characters. Invalid configuration reports
field/category only, never supplied values. Credentials without any configured
export endpoint are invalid. Ambient generic/signal OTLP headers and application
JWTs/cookies must not become diagnostic headers. This adds no arbitrary-header
forwarding or URL-embedded credential support.

Retain raw URL validation, production HTTPS and the existing explicitly declared
trusted-private-HTTP exception. When one credential is shared across signals,
configured endpoint origins must agree; redirects must not send credentials to
a different origin. Certificates are verified, preserving signal-specific TLS
configuration. Authorization is sent only by the parent-owned transport to the
explicit receiver, never to a DNS child or through public metrics/error output.

## Closed application metrics

An optional outbound OTLP snapshot exports only the five existing application
metric families, with their original Prometheus-compatible semantic identities:

- conversations_operations_total: monotonic counter; service/stage/outcome/
  failure_code.
- conversations_operation_duration_seconds: seconds histogram; service/stage/
  outcome, preserving bucket boundaries, counts and sum.
- conversations_http_requests_total: monotonic counter; service/normalized route/
  method/status_class.
- conversations_http_request_duration_seconds: seconds histogram; the same HTTP
  labels, preserving bucket boundaries, counts and sum.
- conversations_active_connections: gauge; service.

Use only closed metric names, label keys and bounded values already permitted by
application diagnostics. Unknown metrics/labels/private values do not escape from
arbitrary registry additions. Export must not mutate counters, scrape itself or
create a second instrumentation registry. Preserve cumulative counter/histogram
semantics, process start/reset identity and existing PromQL, including histogram
queries. The backend's OTLP translation is separately verified before deployed
acceptance; raw scrape text is not a remote-write payload.

## Bounds and ownership

Metrics export defaults off. When enabled, use a 30-second default interval,
configurable within 1–300 seconds. Limit a metrics request to 256 KiB and 2000 data
points, with at most one in-flight export and one replaceable pending snapshot.
Skip oversized/unavailable work rather than accumulate an unbounded queue or
block application activity. Later cumulative snapshots can include increments
from a dropped diagnostic snapshot; no application job is replayed.

All metric/trace timers, exporters, DNS lookups, TLS sockets and queued work belong
to the same service diagnostics lifecycle. Preserve the existing shutdown budget
and bounded lookup-child behavior; do not duplicate telemetry ownership. Disabled
signals create no timer, connection, DNS child or background work. Failed startup
and close attempt all owned cleanup, leave no child/socket/timer, and report
deadline/failure truthfully.

Collector DNS/network/authentication/quota failure affects diagnostics only.
Readiness still depends on application dependencies, durable commands/results
remain correct and provider inference is not repeated. 401/429/failure bodies,
credentials, endpoints and private content must not enter default logs, exported
metrics/spans, browser assets, child IPC/environment or review artifacts.

## Verification and external acceptance

Use actual transport/OTLP receiver tests for both signals, correct/no auth, raw
configuration rejection, metric conversion/reset/histograms, bounded overlap/
oversize/drop and privacy. Exercise real collector DNS failure, healthy and
disabled shutdown with the original timeouts, plus existing service/browser/
ownership gates. Local success is not cloud ingress acceptance.

The selected target must have verified card-free/$0 entitlements, least-scope
write-only credentials/rotation, retention/quota caps and no paid fallback.
Deployed evidence must show actual receiver ingestion/PromQL names, private
operational reachability, credential/privacy protection and outage/shutdown
behavior. Those remain #24/#26; managed datastore/network policy remains #64.
