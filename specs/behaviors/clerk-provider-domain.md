# Clerk authentication on a provider-owned production domain

The personal workspace can use an assigned Vercel hostname without buying a
domain or creating a replacement Clerk application. The original application's
production instance owns identity. This optional hosting configuration preserves
personal account behavior and existing workspace/API authorization. It does not
select a deployment provider or claim an active deployment by itself.

## Authentication transport

When the configured production Clerk SDK uses its supported same-origin Frontend
API proxy, requests in the exact `/__clerk` namespace must reach the existing
Clerk middleware, including JavaScript/static-looking paths and query variants.
Similar prefixes outside that namespace gain no proxy exception. The SDK owns
proxy activation, target selection, credential forwarding and response handling;
the application adds no arbitrary proxy target or custom token/cookie relay.

The production secret key stays server-only. Public browser configuration contains
only the publishable key and intended public origins. A proxy setup failure must
not switch to development credentials, bypass authentication or expose a private
key in responses, logs, recordings, client assets or review evidence.

## Existing route and session policy

Sign-in, sign-up and sign-out retain their existing public behavior. All other
application/API routes retain their existing Clerk protection. Ordinary Next.js
internals and unrelated static assets keep their established matching behavior.
Matching the proxy namespace is not a general public-route exemption: the pinned
SDK handles an enabled proxy before the existing protection callback; otherwise
that callback and normal routing remain authoritative.

The [personal workspace](../screens/workspace.md) retains identity-keyed session
cleanup, ownership, token refresh and durable conversation recovery. No fixture
flag, shared-domain hostname or proxy response replaces backend issuer, session,
Origin/authorized-party and account checks. Existing Convex data is untouched.

Because a provider-domain proxy instance issues session JWTs with the exact
proxy Frontend API URL (`https://<provider-host>/__clerk`), backend
authentication configuration (`CLERK_JWT_ISSUER_DOMAIN`) accepts either an exact
HTTPS origin (`https://<host>`) or an exact HTTPS `/__clerk` proxy issuer
(`https://<host>/__clerk`).
Trailing slashes, additional path segments, other paths, query strings,
fragments, embedded credentials, and non-HTTPS schemes remain rejected, and
runtime JWT verification still requires exact equality between `claims.iss` and
the configured issuer.

## Verification and deployment boundary

Verify the actual pinned Next middleware matcher against proxy JavaScript paths,
query variants, the namespace root/subpaths and similar-prefix static paths,
alongside normal application/auth/API/static behavior. Preserve existing web
configuration, authentication, privacy and production-build checks.

Actual deployment uses live keys, a production instance for the assigned hostname
and the SDK's required platform configuration. Verify the real reachable proxy
and personal sign-in before treating that instance/domain as operational. No DNS
record on a provider-owned hostname or paid upgrade is assumed. Account Portal
and full custom-domain branding are not required by the embedded workspace.
Local/synthetic checks remain distinct from real provider verification and
deployed lifecycle acceptance under #26/#24.
