---
status: done
depends: [workspace, private-operational-listeners]
specs:
  - specs/behaviors/clerk-provider-domain.md
  - specs/screens/workspace.md
issues: [68, 26, 24]
pr: 69
---

# Plan: Match the Clerk proxy on a free provider domain

## Scope

Implement the narrow frontend middleware seam required by the actual existing
Clerk production-instance setup for conversations-slice1.vercel.app. Preserve
pinned SDK7.4.1, personal identity and application authorization. Actual cloud
configuration/proxy verification/production sign-in remain release acceptance,
not a promise from this local prerequisite. Managed datastore/network policy is
independent and not adopted here.

## Implements

- Provider-domain authentication: exact proxy namespace reaches Clerk middleware,
  including static-looking requests; SDK retains activation and forwarding.
- Workspace identity: existing public auth routes and protected personal
  application/session lifecycle remain authoritative.

## Approach

1. Review this contract/plan and pinned SDK behavior before code. Its supported
   provider-domain proxy returns before the existing authentication callback.
2. Reproduce the missed proxy JavaScript asset with Next's own pinned middleware
   matcher, then add only a literal proxy matcher to existing middleware config.
   Do not create a new public-route exemption or custom proxy implementation.
3. Verify exact namespace/prefix boundaries, ordinary static/application/API/auth
   routes, web type/lint/build and existing relevant auth/privacy behavior.
4. Document actual live-key/platform-environment requirements and deployment
   verification gates. Publish honest current/reference media, separate reviews,
   required checks and normal exact-head merge with local-only change records.

## Validation

- [x] Specification/design accepted; no provider/topology or credential policy
      is silently changed by the optional matcher seam.
- [x] Pinned Next matcher reproduces the missed asset before the fix and passes
      exact namespace, query and normal-route/static boundaries afterward.
- [x] Clerk protection callback/public auth routes remain unchanged, forwarding
      stays in the pinned SDK, and no secret/development fallback is added.
- [x] Relevant web checks/build and existing auth/privacy behavior pass.
- [x] Runtime/operator documentation separates local readiness from real proxy,
      personal sign-in and deployed release acceptance.
- [ ] PR embeds scoped screenshots/silent flow; exact independent/free-model
      review and required CI gate normal merge; actual receipt stays truthful.

## Risks / unknowns

- The SDK's automatic proxy is conditional on production keys/platform settings;
  a matcher alone cannot verify an undeployed provider domain.
- Explicit domain/proxy overrides can change SDK activation. Verify the locked
  implementation and actual environment rather than guessing those settings.
- The assigned domain is accepted by the owner's real dashboard, but remains
  Unverified pending deployment; production OAuth/backend configuration is separate.

## Notes

Starts after actual PR67 normal merge ca86a8dc4ade5d08cb2994c9562ffd1a3ea8dbc6.
The Vercel Hobby project has no deployment. Original Clerk application remains;
its new production keys are locally retained/backend-validated, not supplied to
this worktree or tests. No new card/paid plan/Marketplace identity application.

Implementation checkpoint: the actual Next matcher first reports two passing
groups and one failing Clerk JavaScript assertion. The literal namespace corrects
all three groups without changing the authentication callback. Full web unit
suite 47/47, lint/typecheck and synthetic production build pass; 37 static assets
contain no server-secret canary and the compiled proxy matcher enforces the exact
boundary. No owner credentials, network request or real production sign-in is
needed for those tests. Publication and exact-head gates remain pending.

PR #69 embeds a new actual Clerk domain-setup screenshot with Unverified status
and no key material, plus explicitly labelled unchanged workspace image/silent
flow references from PR #67. GitHub renders the assets, the new image bytes match
and its temporary file is removed. Both independent axes and separate actual
free Glyph approve documentation-corrected `a4c0b96` (18845 ms, no tools); runtime
remains `cd2e88b`. Final closeout-head reviews, hosted checks and normal exact-head
merge remain mandatory external publication gates; the last checkbox stays
unverified in this frozen pre-merge receipt, with actual completion recorded in
PR #69/issue #68. Nothing here claims actual production proxy verification.

## Follow-ups

Tracked as #26 real Vercel/Clerk proxy and personal sign-in, release artifacts and
backend issuer/authorized parties; #24 deployed security/diagnostics. #64 retains
managed-service trust/loss-policy review.
