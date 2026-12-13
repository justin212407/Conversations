---
status: in-progress
depends: [workspace, workspace-browser-regression]
specs:
  - specs/architecture.md
  - specs/behaviors/conversation-lifecycle.md
  - specs/api/conversations.md
  - specs/screens/workspace.md
  - specs/behaviors/service-regression.md
issues: [40, 24, 25, 26]
awaits:
  - "Owner-accessible deployment target with verified zero expenditure and actual deployed voice/text/security/operational evidence under #26 and #24."
---

# Plan: Durable conversation

## Scope

Deliver the remaining persistent personal-account voice/text lifecycle after the service and account/storage foundations. GitHub sub-issues carry the bounded work and their acceptance checklists.

## Implements

Architecture, lifecycle, REST/event/job contracts, and final deployment behavior.

## Approach

Build on #18's Drizzle migrations, verified Clerk account projection, ownership-scoped persistence, and shared subscription-authorization boundary, delivered by the [persistence/auth plan](persistence-auth.md). The [conversation API plan](conversation-api.md) adds owned CRUD/history, durable text admission/retry, finalization, and validated event/job handoff (#19). The [text-generation plan](text-generation.md) implements fenced BullMQ/Gemini execution, complete bounded context, durable failures/retry, lease recovery and the provisional snapshot contract (#20). The [realtime plan](realtime.md) adds API-owned one-use tickets/access checks/event relay, database-free WebSocket delivery, atomic checkpoints and the browser recovery interface (#21). The [workspace plan](workspace.md) implements the personal Clerk/REST/realtime UI, bounded unresolved delivery identity, paginated history and keyboard/mobile recovery flows (#22). Implement voice (#40) through the [Gemini plan](gemini-live.md), after the already merged workspace and browser foundations. Add observability (#24) and CI/regression coverage (#25) alongside those features. Require the [workspace browser regression plan](workspace-browser-regression.md) after the merged dependency stage: portable pinned frontend/browser CI must exercise the shared production session boundary and normal browser store/API/transport against actual isolated services, preserving separate renderer and foundation proofs. Its verified closeout is a prerequisite for the combined regression criterion; synthetic sessions do not claim real Clerk sign-in or voice acceptance. Complete cutover/deployment evidence (#26). Maintain the private change journal after each small change. Absorb the workspace follow-ups: integrate voice with the established personal shell and stored history; evaluate patched optional telemetry dependencies and safe diagnostics in #24; retain controller/browser/real-service regressions in #25; complete actual frontend/service deployment and cutover proof in #26.

## Validation

- [x] Account isolation and conversation CRUD/history pass integration tests.
- [x] Text generation persists results and handles duplicate delivery/failure.
- [x] Realtime authenticates, orders updates, and recovers after disconnects.
- [x] The workspace supports create/type/stream/reopen/continue.
- [x] Real voice calls persist history and resume with prior context.
- [ ] CI, security basics, and cross-service diagnostics cover the complete flow, including the required [workspace-browser-regression](workspace-browser-regression.md) renderer/real-service/session/privacy/cleanup evidence and separate full voice acceptance.
- [ ] Local Compose and one production environment pass the slice acceptance.

## Risks / unknowns

Real authentication/provider credentials and cloud provisioning must be available for external validation. No credential absence authorizes a production auth bypass. Existing Convex data remains untouched.

## Notes

The account/storage boundary merged in PR #28, conversation API/transactional commands in PR #29, text generation in PR #30 and realtime in PR #31. The personal workspace PR #32 actually merged and issue #22 is closed. Real Clerk personal sign-in without organization selection and four actual Google text turns proved create/type/stream/reload/reopen/continue, complete remembered context, eight stable unique persisted message IDs and zero microphone requests. Later separate read-only real-Clerk checks preserved those identities through reload/list/reopen, including after the dependency migration. The workspace checkbox is therefore checked; these live observations are distinct from synthetic identity/provider fixtures.

The service diagnostics foundation merged in PR #33 and portable service/container regression in PR #34. Frontend error/privacy and strict origin configuration merged in PR #37. Compatible dependency PR #36 and schema/legacy PR #38 are merged; PR #38 merged as acf433a6c73673732e8a05040d4b311c08f1c0f1 after both review axes and local evidence. Its 129 automated tests, actual isolated service/controller/process/container/browser checks and zero-high/critical audit are recorded in that completed plan. Lower-severity findings, the inherited shared UI 23 diagnostics and widget footer TS2367 remain explicit; none establishes full voice or production acceptance.

The [workspace-browser-regression](workspace-browser-regression.md) closed out in PR #39 with verified renderer, actual service-backed browser/session/privacy/recovery, joined cleanup and bounded diagnostic shutdown evidence. Its functional source `407f849` passed the complete scoped local gates and both independent reviews under the historical hosted waiver. This satisfies the portable browser portion absorbed by this plan. All completed predecessor plans remain frozen; this active umbrella owns final release reconciliation.

Voice #40 is complete through merged PR #51, including the accepted physical blue-pine conversation and fresh-session contextual resume with durable completed rows. Shared transaction ownership #52/PR #53 is complete. Local voice correlation is complete through PR #44, and combined lifecycle/portable CI #25 is complete through PR #45. Vapi #23/draft PR #35 remain superseded. The separate [probe plan](gemini-live-probe.md) remains provider-only evidence; the later application/physical acceptance supplies the checked voice criterion.

PRs #55/#58/#56/#57 added safe product entrypoints, retained widget build, verified backend local operations/recovery, production web packaging and the deployed observability/security runbook. Their required hosted jobs passed; the former billing lock is historical. A fresh PR #59 audit later disclosed retained Convex findings, remediated through completed #60/merged PR #61 with a zero-high/critical audit and passing required hosted checks. Merged PR #59 publishes the exact source-pinned production-image receipt. The [owner frontend rehearsal](../docs/owner-compose-verification.md) now verifies fresh complete Compose, real Clerk sign-in and exact durable recovery through independent worker/API/realtime/frontend restarts at source `98e232e109725c24f66472d855442515ed725200`, using deterministic text without new provider calls.

The combined CI/security/diagnostics and local-plus-production criteria remain unchecked for their unfinished deployed scope. #24 retains production secret/HTTPS/WSS and operational evidence; #26 retains verified zero-charge hosting, target configuration, the full deployed lifecycle and final release records. No paid funding, billing activation, production auth bypass or Convex data operation is authorized. Existing Convex data remains untouched, and the central local change journal stays ignored.

## Follow-ups

Later features remain in Slices 2–5.

Tracked as #26: draft PR #63's free-hosting alternative requires owner review, actual zero-charge capacity/domain/authentication verification and a separate deployment implementation before the remaining deployed acceptance can be completed.
