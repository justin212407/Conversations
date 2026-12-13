---
status: done
depends: [lifecycle-voice-completion]
specs:
  - specs/architecture.md
  - specs/behaviors/service-regression.md
issues: [26]
pr: 62
---

# Plan: Rehearse the fresh owner-configured frontend

## Scope

Verify the already merged local frontend Compose entry point at source
`98e232e109725c24f66472d855442515ed725200` with the owner's existing Clerk
configuration. This is the missing owner-authenticated frontend counterpart to
the synthetic backend recovery rehearsal in PR #58. No application behavior,
schema, dependency or provider policy changes are planned.

## Approach

1. Archive tracked source only, verify the local Docker endpoint, and allocate
   fresh project-owned volumes, images and loopback ports outside existing stacks.
2. Create a private operator environment containing only the required Clerk
   fields and a fresh internal secret. Use deterministic text and an empty Google
   key; do not copy the root environment file or supply secrets to builds.
3. Start the complete frontend Compose profile with explicit migration gating.
   Observe readiness and an empty workspace through the normal Brave profile.
4. Sign in, create a synthetic conversation, send deterministic text, reload,
   reopen, and continue after independent worker/API/realtime/web restarts.
   Compare durable identities directly in the owned database.
5. Record source-pinned results and any actual limitation; capture product-only
   screenshots/recording after authentication, excluding credentials and audio.
6. Stop only task-owned resources, retain any owner-authenticated data privately,
   and publish reviewed evidence without implying deployed acceptance.

## Validation

- [x] Fresh complete frontend profile starts with successful migrations and healthy backend services.
- [x] Real Clerk browser sign-in reaches an initially empty isolated workspace.
- [x] Create, deterministic text completion, reload, reopen and continuation work through the real UI.
- [x] Independent worker, API, realtime and web restarts preserve exact durable message/operation identities and permit further turns.
- [x] Product-only media, secret-safe receipt, private retained state and scoped shutdown are recorded.
- [x] Required independent reviews, media-bearing PR and hosted checks pass before merge.

## Notes

This rehearsal is independent of the synthetic final-image receipt: it exercises
the existing Compose `frontend` development target, not the production `web`
target. It does not re-run live Gemini or microphone acceptance. Existing Convex
data and all existing owner/other-project stacks remain untouched.

Both independent review axes pass functional evidence `c45ba05`; the rebased functional head `52b32daf6d28cfff16e47fca55e31754aaa20550` passes all required jobs in hosted run 49020591963. PR #62 embeds two actual current screenshots and two sampled viewport recordings, with remote rendering/byte identity verified before exact local media deletion. The stack is stopped with both volumes and a private catalog-checked backup retained. This closeout adds documentation/plan metadata only and incorporates merged image receipt PR #59; actual local-runtime evidence remains pinned to `98e232e`. Final exact-head reviews and renewed required CI gate the normal merge.

## Follow-ups

Tracked as #26: verified zero-charge hosting, target-specific release configuration
and the actual deployed lifecycle. #24 retains production security and operational
evidence. Epic #15 remains open until those criteria pass.
