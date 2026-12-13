# Public application and private operational listeners

The deployment can expose public REST/WebSocket traffic without exposing internal
authorization, metrics or detailed dependency health on the same ingress. Keep
the API, worker and realtime as separate existing processes; listener separation
does not add a proxy, service, database owner or paid platform dependency.

## Configuration and compatibility

`PUBLIC_PORT` is optional server-only configuration for API/realtime. When absent,
the existing single-listener behavior on `HOST`/`PORT` remains, including local
Compose probes and diagnostics. When present, the application listener uses
`HOST`/`PUBLIC_PORT` and the operational listener uses `HOST`/`PORT`. Both must be
valid distinct TCP ports. Invalid/empty/equal ports and worker `PUBLIC_PORT` use
fail startup with safe field/category errors, never supplied configuration values.

The operator must keep the operational port on the actual private/platform
network, without a public domain or TCP proxy. The software separates listeners;
it cannot create that network isolation. Production TLS/WSS, private HTTP flags,
exact allowed origins and distinct runtime credentials retain their existing
policies. Do not infer network trust from headers, a hostname or this option.

## Route boundary

In separated mode, the public API retains its business REST/OpenAPI and voice
WebSocket, and public realtime retains its history WebSocket. Public requests to
internal authorization, health and metrics routes receive the ordinary safe 404
envelope. Spoofed Host/Forwarded headers, absolute/encoded request targets and
WebSocket upgrades cannot select the operational boundary. Public OpenAPI must
not advertise any now-private operational/internal path as a public API URL,
including metrics, health and internal authorization.

The operational listener serves `/health/live`, `/health/ready` and `/metrics`,
plus the API's existing authenticated `/internal/realtime/redeem`, `/check` and
`/release` routes. It exposes no business REST, public OpenAPI or WebSocket
upgrade, including when a caller has a valid user JWT or ticket. Unknown traffic
keeps safe error behavior without echoing URLs, queries, bodies or credentials.
Internal and metrics bearer checks remain required on that listener; network
location does not replace authorization. Health behavior and metrics-disabled
404 semantics remain as specified by the service foundation/diagnostics.

## Process and resource ownership

Both listeners use the same dependency readiness, drain/closing state, process
metrics and diagnostic registry. Resources, telemetry and signal handlers have
one owner; the additional listener must not duplicate timers, pools, exporters or
instrumentation. Existing public voice/history ownership and bounded shutdown
remain unchanged.

Startup binds both listeners or rolls back owned work and fails safely. A port
collision cannot leave the first listener, signal handler, socket or resource
alive. During shutdown readiness fails closed, intake stops and all owned
listeners/sockets are joined within the existing configured deadline. Resource
and telemetry shutdown run once. A cleanup deadline/failure is not success, and
no new retry/inference or data mutation is introduced to hide it.

## Verification and deployment evidence

Use real HTTP/TCP/WebSocket requests to both listeners, including credential and
header/path/upgrade spoofing, disabled metrics, shared readiness and shutdown,
startup failure on either port and legacy single-listener compatibility. Retain
the existing ownership, privacy, voice/text and browser regressions.

Railway healthchecks target service `PORT`, while an explicitly configured public
domain may target `PUBLIC_PORT`. Its private service URL must include the
operational port for realtime-to-API authorization. The worker retains one
private health/metrics listener and no public domain. Actual platform probes,
domain target ports, private connectivity, TLS/edge logging and collector access
remain deployment checks under #24/#26, separate from local listener tests.
