---
status: done
depends: [lifecycle-voice-completion]
specs:
  - specs/architecture.md
  - specs/behaviors/observability.md
issues: [26]
pr: 59
---

# Plan: Verify the final production image

## Scope

Close the remaining exact-artifact verification gap after merged PR #56. Build the production `web` target from tracked source at `98e232e109725c24f66472d855442515ed725200`, including the final optional public Sentry argument. Existing container receipts precede that final argument change; source checks and hosted CI do not substitute for a final image build and startup observation.

The runtime implementation already exists on merged main. This acceptance task changes no application, authentication, schema, dependency or deployment policy. Cloud deployment and the separate owner-configured frontend rehearsal remain outside its completion claim.

## Approach

1. Archive only tracked source at the reviewed commit into a private directory. Verify the local Docker target, isolate image/container/network names and exclude owner environment files.
2. Build one image with the optional browser DSN omitted and another with a synthetic public DSN. Use only synthetic public configuration and record immutable image identities.
3. Verify the non-root runtime, expected public environment, absence of server-secret image settings, custom-port startup and a successful public sign-in response. Block outbound traffic from the synthetic smoke containers.
4. Check browser startup and secret-safe outputs within that synthetic scope. Preserve the distinction between public-route startup, real owner authentication and live provider acceptance.
5. Publish source-pinned receipts and reviewable PR media, preserving all remaining #24/#26/#15 deployment criteria. Clean up only the task-owned resources after evidence is captured.

## Validation

- [x] Reviewed source and build-context provenance are pinned; owner files are excluded and local resource ownership is explicit.
- [x] Exact-source production image builds with the optional public DSN omitted.
- [x] Exact-source production image builds with a synthetic public DSN configured.
- [x] Both images contain only expected public configuration, no server-secret image settings, and run as the non-root user.
- [x] Both start on a custom port and return a successful sign-in response without exposing synthetic server canaries.
- [x] Synthetic browser/output checks and scoped cleanup are recorded with their actual limitations.
- [x] Documentation, PR media and required independent reviews identify the exact verified artifact and preserve unfinished release acceptance.

## Notes

PR #56 is actually merged at the reviewed source above. Its broader `release-deployment` plan remains planned because real hosting and deployed checks are still incomplete; those external gates do not prevent this independent local image verification. No cloud, live provider, owner browser/session or existing database data is needed for the image smoke tests.

Actual results and boundaries are recorded in [production image verification](../docs/production-image-verification.md). All 23 JavaScript assets per image returned HTTP 200 and matched image files; the configured public DSN appeared in one configured-image asset and zero omitted-image assets. Real Chromium navigation redirected to the deliberately nonexistent synthetic Clerk development handshake; no authenticated browser or Sentry-execution acceptance is claimed. Functional reviews, embedded media and publication are recorded below.

PR #59 publishes that source-pinned receipt with two actual report screenshots and a clearly labelled existing unchanged-primary-runtime flow recording. Remote image/video rendering and screenshot byte identity were verified before temporary media deletion. Both independent review axes and the separate exact-head free Glyph review pass functional `b4c8085`; final closeout reviews and required CI gate the normal merge. The newly disclosed retained dependency findings are resolved by merged PR #61 / completed #60; this branch is rebased onto that merged prerequisite. This evidence still describes the actual images built from `98e232e`, not a new cloud artifact or authenticated browser result.

## Follow-ups

Tracked as #26: owner-configured local frontend sign-in/restart, verified zero-charge hosting, target-specific release configuration and deployed acceptance. #24 and epic #15 remain open.
