---
status: in-progress
depends: [service-regression, workspace-browser-regression]
specs:
  - specs/architecture.md
  - specs/behaviors/service-regression.md
issues: [26]
---

# Plan: Reproducible local operations

## Scope

Document the existing local infrastructure, independent application processes, explicit migrations and recovery operations. Audit exact commands without changing runtime or deployment configuration. This is local operational preparation for #26, not production deployment or issue closure.

## Implements

The accepted architecture's persistent local Compose dependencies and independently runnable frontend/API/worker/realtime, and service-regression's separation of synthetic verification from owner credentials and deployment evidence. No desired runtime behavior changes in this documentation slice.

## Approach

1. Compare scripts, Compose, Dockerfile, example configuration, migration runner and existing development/diagnostic guides.
2. Publish a local operator runbook with prerequisites, private configuration boundaries, infrastructure-only versus complete-app commands and independent process entrypoints.
3. Describe bounded restart, PostgreSQL backup/restore, forward migration and rollback decision procedures, preserving old Convex data.
4. Record pending clean-owner setup and recovery rehearsals honestly; coordinate any Docker/resource use with the release owner before execution.

## Validation

- [x] Commands and configuration expectations audited against committed source without reading real environment files.
- [x] Runbook distinguishes backend foundation, opt-in frontend, synthetic gates and real owner authentication/provider acceptance.
- [x] Independent process, migration, restart, backup/restore and rollback instructions exist with destructive boundaries identified.
- [ ] Fresh unique-project Compose workspace reaches expected dependency/API/worker/realtime health using private development configuration.
- [ ] Clean owner-configured frontend profile signs in and recovers durable history after independent service restart.
- [ ] Owned backup restores into a separate fresh project and preserves expected message/operation identities after migrations.
- [ ] Rollback/recovery rehearsal establishes a compatible application revision or verified restore procedure.
- [ ] Release owner reviews documentation and records actual evidence before closeout.

## Risks / unknowns

Default Compose names, tags and ports are shared defaults, not automatic per-worktree isolation. Complete app acceptance needs owner Clerk configuration; live Gemini is separately authorized evidence and is not required for deterministic local checks. No Docker start, install, build, port binding, secret access or provider call was performed in this audit. The parent coordinates those checks and deployment configuration seams within the standing authorized scope.

## Notes

Source audit at base `39757767249e574fd7ba4ca3e25afaec3f209126`. Existing private Linux regression results belong to separate synthetic evidence, not a new clean owner Compose setup. Status remains in-progress with no PR field while operational criteria remain unchecked.

## Follow-ups

Tracked as #26 — production configuration, deployment, secret handling and actual recovery evidence. This runbook does not close #15, #24 or #26.
