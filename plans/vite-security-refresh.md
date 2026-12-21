---
status: done
depends: [security-schema-legacy, release-dependency-refresh]
specs:
  - specs/behaviors/dependency-security.md
issues: [75, 26, 24]
pr: 76
---

# Plan: Patch retained Vite tooling and restore the audit gate

## Scope

Remediate the newly reported critical Vite resolution in the retained backend's
offline test tooling. Use the compatible Vite 8.3 patch release and its patched
Rolldown artifact. Keep application behavior, audit policy, legacy interfaces and
all stored Convex data unchanged. This is independent of the documentation-only
research PR #63, whose dependency check it unblocks.

## Implements

- Whole-workspace dependency security: include retained development tooling in
  the unchanged zero-high/critical gate, prefer supported compatible fixes, and
  verify the shipped upstream remediation and offline compatibility.

## Approach

1. Record the original graph/audit and existing offline legacy test baseline.
2. Pin direct `vite` to 8.3.7 and regenerate only required lockfile resolutions;
   inspect all Vite/Vitest peer paths and actual Rolldown/native artifact version.
3. Perform a clean frozen install, CLI/import checks and offline compatibility
   tests. Do not run the legacy backend's remote `build`/`dev` commands.
4. Run the unchanged whole-workspace audit and appropriate source checks; retain
   lower findings and actual hosted results rather than suppressing them.
5. Obtain independent specification/standards and separate free-model approval,
   pass required CI, then merge normally and rebase the dependent research PR.

## Validation

- [x] Original main `42eb50b5` reproduces zero high / one critical / 37 moderate /
      five low findings, with affected Vite 8.3.6 paths owned by backend/Vitest;
      original offline legacy tests pass (10 Vitest + 2 Node).
- [x] Supported Vite 8.3.7, compatible engine/peer graph and patched Rolldown
      resolution are verified without unrelated major upgrades or audit changes.
- [x] Clean frozen installation, actual Vite/Vitest smoke and offline legacy
      compatibility checks pass without provider or remote Convex activity.
- [ ] Whole-workspace audit passes with zero high/critical findings and visible
      lower findings; appropriate local and hosted checks pass.
- [ ] Independent reviews and actual free-model approval cover the published
      revision; normal merge closes #75 without closing release parents.

## Risks / unknowns

- Vite 8 ships the affected implementation through Rolldown; a version label
  alone is not proof that the patched dependency/native artifact was selected.
- Platform-specific native dependencies must work with Node 22 on local macOS
  and the Linux CI fixture, not only resolve successfully in a lockfile.

## Notes

Upstream advisory [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7)
identifies Vite 8.3.7 as patched and Rolldown 1.2.17 as the remediation threshold
for this line. Published Vite 8.3.7 metadata selects `rolldown: ~1.2.18` and
supports Node `^20.19.0 || >=22.12.0`; current Node is 22.23.5.
The earlier failed dependency check was reproduced on otherwise unchanged main.

Functional verification: clean frozen installation passes; actual Vite 8.3.7 CLI
and Rolldown 1.2.19 native import pass on Node 22.23.5/macOS arm64. Vitest remains
5.1.0 and the retained backend compiler remains 6.0.3. All non-Vite resolutions
are preserved. Offline legacy tests pass (10 Vitest + 2 Node), as do service
build/typecheck, web 48 tests/typecheck/lint and whitespace checks. Service lint
passes with ten inherited test-global warnings (three shared, seven realtime),
not a zero-warning claim.

The unchanged whole-workspace audit now reports zero high/critical, 37 moderate
and five low findings. macOS harness result is 58/63: five process-owner tests
hit the existing explicit Linux `/proc` precondition; the same five failures
reproduce on unchanged main. They are not passing local checks. Linux hosted
verification remains required; no assertion, guard or audit policy is weakened.

Functional revision `f8d8d3a917ec88b381e5d2ce3385af416a769278` passed both
independent review axes and actual free-model review. This last pre-merge
closeout sets `status: done` and `pr: 76` under the plan protocol; it does not
preclaim hosted Linux success or merge. The final two validation items stay
unchecked because final-revision CI/review and the actual normal merge occur
after this commit. They must gate the merge; #75 remains open until then.
The patch does not complete #24, #26, #15 or deployed hosting/voice acceptance.

## Follow-ups

Tracked as #26/#24 final release checks and #15 epic closure. Hosting qualification
and completed deployed physical voice/context remain open; this patch proves
neither and never accesses existing Convex data.
