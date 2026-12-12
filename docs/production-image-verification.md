# Final production web image verification

Local verification on 2026-12-12 used tracked source at
`98e232e109725c24f66472d855442515ed725200`, after PR #56 merged. This includes
the final optional `NEXT_PUBLIC_SENTRY_DSN` build argument that was absent from
the earlier container rehearsal. It changes no runtime implementation and is
partial release evidence for [#26](https://github.com/justin212407/Conversations/issues/26).

## Artifact provenance

A clean Git archive supplied the build context. Owner environment files, the
local change journal, and untracked CLI configuration were excluded. Both builds
used the production `web` target with synthetic public settings, without any
owner secret or live-provider input. Docker 29.5.2 ran locally on Linux arm64
through Colima; the native legacy builder was used because Buildx was unavailable.

| Public browser DSN | Immutable local image ID                                                  |
| ------------------ | ------------------------------------------------------------------------- |
| Omitted            | `sha256:1df929712b389783c687300773eca05f946e40d566c9d7649cadff706dcf8de0` |
| Synthetic          | `sha256:3b3cc32afe7b077ff996a8500fbcb44a1b72f5cd2656c6f1803da234e77032ef` |

The configured synthetic public DSN was
`https://public@telemetry.example.invalid/1`. These local image identities are
receipts, not registry publications or deployed artifact references.

## Observed results

Both image builds completed successfully. Each image retained the expected five
public configuration values and `NODE_ENV=production`. Image environment settings
contained none of the checked server-secret names: Clerk secret, Google provider
key, database/Redis URLs, internal/metrics credentials, or server `SENTRY_DSN`.
No server secrets were supplied to either build.

Both image configurations specify `USER node`; actual execution reported UID 1000. Each production server started on custom `PORT=3100` in its own task-owned
container on an internal Docker network. An HTTP request inside each running
container returned 200 from `/sign-in`. Runtime-only synthetic server canaries
were absent from the returned HTML.

All 23 packaged JavaScript client assets per image were retrieved over HTTP from
that image's running production server. Every request returned 200, and each
response matched its corresponding image file exactly. Runtime server canaries
were absent from all responses. The omitted-DSN image contained zero assets with
the synthetic public DSN; the configured image contained exactly one.

| Variant   | Ordered asset-manifest SHA-256                                     |
| --------- | ------------------------------------------------------------------ |
| Omitted   | `0f1f51f2822eddf65d3b882315c41677e10165e62e93cdb66629ef35e620221d` |
| Synthetic | `2e02279312e733998474faf261f30c092048c672287dfd26c47c763580b42e20` |

The private manifests record each relative asset path, byte count and content
digest. These observations establish artifact configuration and served-output
boundaries; they do not establish the absence of every possible secret or replace
the existing diagnostics behavior/privacy tests.

## Browser and harness limitations

Native Chromium reached a plain HTTP control on the same isolated network with
status 200. Browser navigation to the actual production sign-in route received a
307 redirect to the deliberately nonexistent synthetic Clerk development
handshake. That external destination could not resolve. Browser sign-in,
authenticated UI operation, and browser Sentry execution were not accepted from
this synthetic check. The successful non-browser route/asset requests above are
recorded separately from that browser limitation.

The first runtime harness also assumed that an internal Docker network would
publish a loopback host port. Inspection and a separate plain-server reproduction
showed a running service and successful internal HTTP with no published port.
The corrected probes ran inside the actual production containers. This was a
harness boundary correction, not an application fix.

After evidence capture, both owned test containers, their internal network and
the two named image tags were removed after checking recorded IDs and ownership
labels. Existing owner and other-project Docker resources were untouched.

## Remaining acceptance

- Finish the owner-configured fresh frontend Compose sign-in and independent
  service-restart/history rehearsal described in [local operations](local-operations.md).
- Verify an owner-accessible hosting target that can run the accepted topology
  within the strict zero-expenditure constraint; complete its release,
  migration, secret, persistence and network configuration.
- Exercise the deployed voice/text lifecycle, HTTPS/WSS, ownership/ticket/origin
  enforcement, diagnostic privacy, metrics, outage and graceful recovery checks
  in [observability](observability.md).
- Publish reviewed release evidence and reconcile #26, #24 and epic #15 only
  after their remaining original acceptance criteria pass.

No new inference, physical microphone recording, cloud deployment, owner data
migration or production acceptance occurred in this verification.
