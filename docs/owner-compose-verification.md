# Owner-configured local Compose verification

On 2026-12-13, the complete existing frontend Compose profile passed a fresh
owner-authenticated rehearsal at source
`98e232e109725c24f66472d855442515ed725200`. This completes the missing real
Clerk frontend portion of the [local operations rehearsal](local-operations.md)
for [#26](https://github.com/justin212407/Conversations/issues/26). It is local
acceptance, separate from production deployment and earlier physical voice tests.

## Source and isolation

A clean Git archive supplied the build context. The existing owner environment
file and local journal were excluded. A private operator file selected only the
existing development Clerk publishable key, server secret and issuer, with a fresh
internal secret and explicit localhost frontend allowlist. No owner secrets were
supplied to builds. Text used the existing deterministic provider; the Google key
was empty throughout, so this rehearsal made no new Gemini inference or microphone
request.

The unique Compose project used ports 55473/56473 for PostgreSQL/Redis and
4410–4413 for API/realtime/worker/web. It used fresh volumes and separate image
tags, preserving every pre-existing owner and other-project stack. Docker 29.5.2
and Compose 5.7.1 ran on the verified local Colima endpoint.

| Target                         | Immutable local image ID                                                  |
| ------------------------------ | ------------------------------------------------------------------------- |
| Backend `services`             | `sha256:ce9e46ab4b494693407a5b804e332c9828ab23a1ef2a5333cd5d58842d990fad` |
| Compose development `frontend` | `sha256:ac7469334a8a7cc3edc6cd4d76df50dd68a0663cc86378b1f2bc86e95c543f7b` |

The frontend target is the development server selected by committed Compose. The
separate production `web` image has its own [verification receipt PR](https://github.com/justin212407/Conversations/pull/59)
on the image-acceptance branch; this rehearsal does not substitute for it.

## Fresh startup and real authentication

Both images built successfully. All seven Compose units started as intended:
PostgreSQL, Redis, API, worker, realtime and frontend ran; the one-shot migration
exited 0. All five committed migrations were present. API, realtime and worker
readiness endpoints returned 200; the frontend public sign-in route returned 200.

Before browser sign-in, the owned database contained zero accounts, conversations,
messages and operations. Normal Brave completed real Clerk Google sign-in without
an organization-selection step. The UI showed an empty workspace. A separate
database checkpoint then contained one projected account and zero conversations,
messages and operations, with the same five migrations.

The first empty conversation was an unrecorded capture-preparation scratch record.
The recorded case created a second conversation through the UI. Its first prompt,
`Compose release check: blue pine.`, received the completed deterministic reply
`Test response: Compose release check: blue pine.`. PostgreSQL contained exactly
one completed operation and two completed text messages for that conversation.

## Reload, reopen and independent restarts

Browser reload and navigation back to the list followed by reopening the same
conversation each restored the first completed turn. Direct database checkpoints
matched its exact message/operation IDs, ordering, state and content fingerprints.

Each following restart used the same explicit project, configuration and service
container. Inspection confirmed a changed process start time, a running process
without an OOM exit and a successful readiness response. After each restart, the
prior database checkpoint matched exactly before any new prompt was sent. A fresh
browser reload restored history and reached `Connected`; a new UI text turn then
completed in that same conversation.

| Independently restarted service | Completed messages afterward | Completed operations afterward |
| ------------------------------- | ---------------------------- | ------------------------------ |
| Worker                          | 4                            | 2                              |
| API                             | 6                            | 3                              |
| Realtime                        | 8                            | 4                              |
| Frontend                        | 10                           | 5                              |

The new prompts named the restarted service, and each deterministic reply echoed
its prompt. All earlier message IDs, sequence numbers, roles, modalities, states
and content fingerprints, plus operation identities and message references,
remained identical after every step. Reload/reopen after all four restarts then
completed one additional turn, preserving the prior ten messages/five operations.
The final database contained two conversations (one empty scratch record), twelve
completed messages and six completed operations, all on the recorded conversation,
with one account and five migrations.

This establishes durable browser continuation and process recovery with real
authentication. Deterministic echoes do not establish new semantic model-context,
live quota or physical hearing evidence; those have separate accepted records.

## Media and operator boundaries

Product-only screenshots and two viewport recordings cover create/send and the
post-restart reload/list/reopen/continue flow. Capture began after authentication;
login screens, credentials, cookies and browser connection handles are excluded.
Native video inspection confirms one video track and zero audio tracks in both
MP4s. The recordings are sampled actual UI frames, not synthetic product mockups.
The four restart outcomes are independently recorded in the database/process
receipts; the recovery recording shows the resulting durable UI flow.

The Mac was initially locked; after the owner unlocked it, the existing approved
browser connection resumed. An unsupported desktop recording route and a separate
connection-approval timeout did not invalidate the successful UI rehearsal.
The first screenshot recorder expected `.jpg` while the CLI wrote `.jpeg` and
captured no usable sequence; that filename error was corrected. Another recording
stopped on a transient navigation guard; the final recorder omits unverified
navigation frames and resumes only on the owned authenticated product route.
These were operator capture limitations, not application failures or passing
authentication evidence.

## Scoped shutdown and retained state

After the successful final checkpoint, only this project's frontend/API/worker/
realtime writers were stopped. A private custom-format PostgreSQL dump was created
(40,659 bytes), and its catalog was readable with `pg_restore --list`; a new restore
is not claimed from that catalog check. The earlier independent backup/restore
rehearsal remains recorded in local operations.

PostgreSQL and Redis were then stopped. All seven owned Compose units are stopped,
and both named volumes, the private runtime configuration and the private backup
are retained for the owner. No `down --volumes`, shared-stack stop, global prune or
Convex action occurred. Resume uses the same explicit project/env/override and
`--profile frontend up --no-build -d`; values remain private.

## Review and portable verification

[Hosted run 49020591963](https://github.com/justin212407/Conversations/actions/runs/49020591963), at functional head `52b32daf6d28cfff16e47fca55e31754aaa20550`, passes all required foundation, dependencies and frontend jobs after incorporating merged dependency remediation PR #61. The primary application, Dockerfile and Compose runtime source is unchanged from the actual `98e232e` rehearsal; the source pin above is not a claim of a second owner test at a later revision.

Both independent specification/standards reviews pass the functional evidence. PR #62 publishes the two actual screenshots and two recordings; all rendered elements and downloaded bytes were verified before temporary screenshots, videos and raw viewport frames were removed. Private receipts, configuration, backup and retained volumes remain outside Git. This documentation-only closeout still requires renewed exact-head review and green required checks before normal merge.

## Remaining release work

No application code, schema, dependency, authentication policy or runtime
architecture changed in this rehearsal. The host-only frontend command remains an
unexecuted alternative; the complete Compose frontend path above is verified.
Production hosting/configuration, deployed HTTPS/WSS and secret boundaries,
observability, outages/drain and the final deployed voice/text lifecycle remain
under #26/#24. The new dependency advisory remediation is tracked separately in
#60 and merged PR #61. The free-hosting proposal is draft PR #63 for owner review;
no new provider is selected by this evidence. Epic #15 remains open.
