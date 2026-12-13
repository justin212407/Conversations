# Clerk proxy on the assigned Vercel hostname

Issue #68 supplies a local middleware prerequisite for the
[provider-domain identity contract](../specs/behaviors/clerk-provider-domain.md).
It does not deploy the application or verify production sign-in.

## Behavior and setup

The existing Clerk Conversations application has a production instance for
`conversations-slice1.vercel.app`, assigned to the owner's separate Vercel Hobby
web project. Its real domain setup accepts that hostname without DNS records and
requires the app's `/__clerk` proxy. Domain status remains Unverified until the
actual deployed proxy passes Clerk's verification. Embedded authentication does
not require Account Portal or a purchased custom domain.

`apps/web/middleware.ts` adds only the explicit `/__clerk/:path*` matcher. Next's
ordinary static-JavaScript exclusion otherwise skips Clerk's browser bundle. The
pinned `@clerk/nextjs` 7.4.1 middleware already recognizes an enabled proxy before
the existing authentication callback; it owns forwarding and credentials. Public
sign-in/up/out and protected application/API behavior remain unchanged. There is
no new public-route exemption, proxy handler, SDK upgrade or identity migration.

For the actual Vercel production deployment:

1. Configure the full Next.js workspace (`apps/web`, repository pnpm workspace
   dependencies) and final public root HTTPS API URL. Do not use a static export.
2. Supply the production instance's `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` at build
   and runtime and server-only `CLERK_SECRET_KEY`. The API separately needs that
   production issuer/verification configuration and exact authorized parties.
   The publishable key intentionally appears in public browser/build
   configuration. Secret values remain in ignored local/operator secret storage,
   never this document, tests, client assets, images, recordings or public logs.
3. Expose Vercel's system environment correctly: the pinned frontend helper uses
   `VERCEL_TARGET_ENV=production` and the assigned
   `VERCEL_PROJECT_PRODUCTION_URL` to select the automatic proxy for a live key.
   The middleware independently recognizes supported provider hostnames. Existing
   explicit Clerk domain/proxy overrides suppress automatic selection; changing
   those is a separate configuration decision, not a substitute for verification.
4. Keep the normal sign-in/up routes and embedded personal-account settings.
   Configure actual production Google OAuth credentials/redirects if Google is
   enabled; development shared OAuth credentials are not production acceptance.
5. Deploy the reviewed source with live keys and verify Clerk JavaScript/Frontend
   API requests under `/__clerk` reach the SDK instead of a static 404/auth loop.
   Run the domain's Verify proxy action, then real personal sign-in and protected
   application/API checks. Validate issuer/authorized parties and cross-owner/
   Origin denial before release acceptance.

A local matcher test does not prove proxy reachability, live OAuth or any of those
deployed checks. Existing data/Convex and retained development credentials stay
untouched. The separate managed datastore trust/recovery profile remains #64;
full deployment and security/observability acceptance remain #26/#24.

## Local verification

The regression imports actual middleware configuration into Next 16.4.5's
`unstable_doesMiddlewareMatch`. Before correction, the proxy JavaScript assertion
fails while normal/static-prefix groups pass (two pass, one fail). After adding
the literal namespace, all three groups pass: seven proxy root/subpath/static/
query cases, six unrelated static/prefix exclusions and nine established
application/auth/API paths. No keys, network or inference are needed.

The full web unit suite passes 47 tests, including these three groups. Web lint and
typecheck pass. The synthetic production build passes in 8.19 seconds. All 37 static assets exclude
the server-secret canary. Its compiled middleware manifest contains the explicit
proxy entry, matches the Clerk JavaScript asset and rejects the similar-prefix
asset. The build-generated next-env declaration change is restored; no owner keys
are loaded. These checks are source readiness, not live identity proof.
