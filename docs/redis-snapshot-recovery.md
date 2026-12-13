# Redis snapshot recovery and transport fencing

This local prerequisite for [#64](https://github.com/justin212407/Conversations/issues/64)
preserves ticket/release guarantees before considering snapshot-backed managed
coordination. It does not select a provider or prove Aiven Free Valkey settings,
TLS, backup recovery, hosting, or production acceptance under #24/#26.

## Behavior and architecture

The separate web, API, worker and realtime services remain. Only the API owns
database-backed transport authorization; realtime continues calling the existing
authenticated internal API and has no PostgreSQL credential.

Migration `0005_transport-ticket-fencing` adds `transport_tickets`. PostgreSQL
records a SHA-256 ticket digest, purpose, immutable issued account/conversation,
exact Origin, optional voice session, fixed deadlines and consumption/release
timestamps. It stores no raw ticket, Clerk JWT, provider secret or transcript.
Redis retains bounded delivery data and `GETDEL`; PostgreSQL now rejects a second
redemption even if Redis restores that deleted key. Realtime connection IDs refer
to consumed ledger rows. Access checks require both live Redis state and an
unreleased current-owner PostgreSQL record; acknowledged release persists before
Redis deletion. Voice consumption commits before the existing exclusive voice
claim. Neither admission nor an uncertain database outcome retries inference.

Issuance prunes at most 100 expired rows using `SKIP LOCKED`, only after their
full connection/session deadline. Live consumed/released rows remain tombstones
through that deadline. Missing pre-ledger rows, unavailable authority and restored
expired/pruned state fail closed. Current ownership/deletion is rechecked without
rewriting the historically issued owner.

The user flow stays sign in, create, speak/type, reload/reopen and continue. An
invalid restored connection closes and obtains a fresh ticket before reconciling
authoritative history. Completed messages retain their IDs/order/content.
Expired or lost voice sessions are not silently resumed. The local synthetic
browser fixture supplements earlier real Clerk/physical voice evidence; it does
not replace production authentication or hearing checks.

## Queue recovery remains explicit

PostgreSQL operation status/execution tokens already prevent a terminal BullMQ
job from repeating inference or appending results twice. If a snapshot loses a
job after its outbox acknowledgement, the existing relay does not automatically
republish it. The fixed operation lease eventually expires; the ordinary recovery
loop explicitly interrupts it, and user retry creates the documented new
operation/assistant identity while preserving the original user message. This
change does not promise zero loss of ephemeral Redis work or add provider retry.

## Verification

At functional source `333a5319a4671000a7aaf064f019817772eaa884`, the complete
synthetic service suite passes 379 tests: shared 7, database 43, runtime 105,
realtime 18, worker 14, provider 85 and API 107. Builds and service typechecks
pass; lint has zero errors with three inherited shared-test warnings.

Fourteen new tests use isolated real PostgreSQL 17 and Redis 7.4, including Redis
`DUMP`/`RESTORE` with original absolute expiry. This injects snapshot rollback;
it is not an Aiven power-off/backup test. Before the fix, all three new denial
assertions failed: consumed history ticket, released history grant and consumed
audio ticket before voice claim. They now pass, alongside:

- Concurrent copied tickets across independent API/store instances, exact
  scope/purpose/Origin/deadline binding and no persisted bearer credentials.
- Lost PostgreSQL commit acknowledgement, pre-ledger rejection, bounded expiry
  cleanup, immutable ownership loss and an additive five-to-six migration that
  preserves existing history and serializes repeated migration runners.
- A real gateway closing a restored released grant, denying the old ticket and
  reconnecting with a fresh ticket to identical durable history.
- A restored waiting BullMQ job after completion causing no new provider call;
  a lost acknowledged job expiring explicitly and ordinary retry succeeding.

The first full run exposed a composite foreign-key conflict with the existing
ownership-loss fixture. Separate account/conversation references now retain the
issued historical scope, while current-owner checks still deny access; the
original regression is unchanged and passes. A 71-second fixture HTTP keepalive
delay was corrected only in test cleanup after WebSockets join; the gateway case
then passes in about 1.25 seconds. Production shutdown budgets are unchanged.

All 12 actual rendered/browser integration cases also pass after installing the
repository-pinned Chromium 1254. The initial run had one pass/eleven failures
because that executable was absent; the corrected run passes without application
changes. Scoped database/API/worker lint and corrected database typecheck pass.

The new silent current-source recording shows list/create, text, synthetic voice,
reload/list/reopen, restored released-grant rejection, automatic fresh-ticket
recovery, continued text and another reload. All six completed messages retain
unique IDs; the first four are exactly unchanged across recovery. It uses one
synthetic voice response/transcription. The 11.33-second MP4 has one video track
and zero audio tracks; two new screenshots show the fresh and recovered views.
No authentication screen, owner credential, physical microphone or real inference
was recorded. [PR #65](https://github.com/justin212407/Conversations/pull/65)
embeds the two screenshots and recording. Remote rendering and all three asset
byte identities were verified before the exact temporary files were removed.

At receipt head `7be8b173c42a5870b4dc92d43716ae0c76df5b5f`, both independent
Spec/Standards reviews and the actual separate free Glyph review approve.
[Hosted run 49108405436](https://github.com/justin212407/Conversations/actions/runs/49108405436)
passes foundation, dependencies and frontend, including full Linux harness,
container lifecycle, shutdown, browser and dependency checks. Final documentation
closeout still receives its own required merge checks. These are local/CI
receipts, not actual managed Valkey or deployed acceptance.

## Rollout and rollback boundary

1. Use the existing [backup/migration procedures](local-operations.md). Retain
   the current PostgreSQL state; do not overwrite it with a Redis snapshot or
   import old Convex conversations.
2. Stop new admission and retire all API versions that trust Redis alone. Drain
   their voice work and history sockets within existing shutdown bounds. Apply
   the additive migration before new API admission, then verify readiness.
3. Start only fenced API versions with the existing distinct runtime secrets and
   private internal transport. Reconnect clients with fresh tickets and history
   reconciliation. Pre-ledger Redis tickets/grants are intentionally denied.
4. A compatible fenced release may use the same additive schema. Do not roll back
   to an unfenced API while accepting snapshot-restored state; stop admission
   and perform an isolated transport cutover instead. A mixed-version deployment
   does not establish these guarantees.
5. PostgreSQL rollback itself is outside this Redis-only guarantee. Follow the
   isolated restore/cutover procedure with fresh transport state and explicit
   operational verification, never a blind Redis-volume reuse.

Before adopting managed Valkey, #64 still requires actual free-service TLS/CA and
hostname checks, noeviction/Lua/BullMQ compatibility, configured persistence,
power-on recovery and recorded loss bounds. Production Clerk/DNS, private
operational reachability, ingress privacy and deployed voice/text acceptance
remain #24/#26. No paid fallback or card verification is authorized.
