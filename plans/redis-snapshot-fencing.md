---
status: done
depends: [lifecycle-voice-completion]
specs:
  - specs/behaviors/transport-ticket-recovery.md
  - specs/api/conversations.md
  - specs/behaviors/gemini-voice.md
issues: [64, 24, 26]
pr: 65
---

# Plan: Preserve transport fencing across Redis snapshot recovery

## Scope

Implement the local durable ticket/connection authority required before adopting
snapshot-backed managed coordination in #64. Preserve the separate services,
public API, short-lived Redis credentials, PostgreSQL operation authority and
existing queue-expiry recovery. Provider selection, actual managed settings,
production identity/private networking and deployed acceptance remain #26/#24.

## Implements

- Transport recovery: hashed durable ticket consumption and acknowledged release
  survive Redis-only rollback, with scoped authorization and bounded retention.
- Conversations: one-use history tickets, live access rechecks and fresh-ticket
  socket recovery retain the public protocol.
- Gemini voice: durable ticket consumption precedes the existing one-owner claim;
  no additional provider call, automatic retry or raw audio persistence.

## Approach

1. Reproduce restored consumed history/audio tickets and released grants against
   isolated real storage; retain failing pre-fix evidence.
2. Review the specification and additive migration design before implementation.
   Store only scoped ticket digests/deadlines/state; no bearer credential copies.
3. Integrate issuance/atomic consumption/live checks/release with PostgreSQL;
   preserve Redis GETDEL and fail closed on uncertain database outcomes.
4. Exercise concurrent redemption, expiry/pruning, rollback and current socket/
   voice/queue recovery. Verify additive migration and independent API instances.
5. Publish source-pinned results, embedded current flow media and independent
   reviews; merge only after normal CI/free-model review gates. Keep provider
   checks in #64 open until performed on the actual selected service.

## Validation

- [x] Real rollback fixture reproduces the original consumption/release gaps.
- [x] Specification/design reviewed; additive migration applies idempotently to
      existing conversation history without exposing credentials.
- [x] Concurrent/restored history and audio tickets consume at most once across
      API instances; wrong scope/Origin/purpose and uncertain storage fail closed.
- [x] Acknowledged release cannot be reversed by restoring its Redis grant;
      expired/pruned authority never admits an old ticket or connection.
- [x] Actual sockets recover with fresh tickets/history; voice ownership remains
      singular and no new real inference is required.
- [x] Terminal-job replay does not rerun inference; acknowledged-job loss reaches
      bounded explicit interruption and normal user retry remains available.
- [x] Relevant storage/API/worker/realtime/browser/privacy gates pass, exact-head
      reviews and required CI pass, and media/receipts preserve external limits.

## Risks / unknowns

- Redis and PostgreSQL are not one transaction: orphaned issuance or consumed
  tickets on failure must fail closed, with fresh-ticket recovery.
- This ledger does not survive a rollback of PostgreSQL itself; that requires an
  isolated restore/cutover and fresh transport state.
- Actual Aiven settings/CA, BullMQ compatibility and backup power-on behavior are
  unverified. Local rollback evidence must not be called provider acceptance.

## Notes

Started from merged main `1a2870948e560a07223afc0e12f8e79f059d08e8` after PR #62.
PR #63 remains a conditional research draft; no hosted configuration is selected
by this local feature. No owner credentials, old Convex data or cloud resources
are required.

Functional `333a5319a4671000a7aaf064f019817772eaa884` passes all 379 service tests
and all 12 real browser integration cases, with synthetic identity/providers/audio
and isolated real storage. Both independent review axes pass. The first broad
suite exposed the composite ledger FK's ownership-change conflict; independent
references plus current-owner rechecks correct it while preserving the original
periodic-access regression. Initial browser failures were an absent pinned
executable; installing it resolves the setup. The new current-source silent flow
and two screenshots preserve exact history after a restored released grant. See
[recovery evidence](../docs/redis-snapshot-recovery.md) for scope and rollout.
PR #65 embeds the new two screenshots and silent recording; remote rendering and
all asset bytes match, and 56 temporary media/frame files were removed afterward.
Hosted run `49108405436` passes all three required jobs at `7be8b173`: foundation
`151062281195`, dependencies `151062280959`, frontend `151063923364`. Both final
independent review axes pass that exact head, and actual separate Command Code
`stealth/glyph-cluster:free` returns APPROVE for it, with matching model start/end,
successful `end_turn`, no tools and 237461 ms. Final documentation closeout
reviews/required checks gate the normal merge; no managed-service or production
acceptance is implied by this completed local plan.

## Follow-ups

Tracked as #64 managed-service compatibility and #24/#26 deployed acceptance.
