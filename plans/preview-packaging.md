---
status: done
pr: 73
depends: [clerk-provider-domain-proxy, managed-datastore-profile]
specs:
  - specs/behaviors/clerk-provider-domain.md
issues: [26, 24]
---

# Plan: Hosted preview services Dockerfile and Clerk proxy issuer support

## Scope

Resolve two concrete hosted deployment blockers discovered during pre-deploy inspection of Railway and the production Clerk provider-domain instance (`#26`, `#24`):
1. Provide a standalone `Dockerfile.services` mirroring `Dockerfile`'s `services` stage so Railway (whose `build` schema supports `dockerfilePath` without multi-stage `--target`) can build API, worker, and realtime directly from an exact merged `main` SHA while `Dockerfile` keeps `web` as its final stage.
2. Allow `CLERK_JWT_ISSUER_DOMAIN` in `apps/api/src/auth.ts` to accept an exact HTTPS `/__clerk` proxy issuer (`https://<host>/__clerk`) in addition to an exact HTTPS origin, matching the actual production Clerk provider-domain Frontend API URL (`https://conversations-slice1.vercel.app/__clerk`).

## Implements

- Clerk provider-domain backend issuer validation (`specs/behaviors/clerk-provider-domain.md`): exact HTTPS origin or exact `https://<host>/__clerk` issuer with strict rejection of trailing slashes, extra paths, query/fragment, credentials, or non-HTTPS URLs, preserving exact `claims.iss === config.issuer`.
- Standalone backend services container build (`Dockerfile.services` + `scripts/test/deployment-packaging.test.mjs` parity and boundary enforcement + `docs/deployment-readiness.md`).

## Approach

1. Update `specs/behaviors/clerk-provider-domain.md`, `docs/deployment-readiness.md`, and this plan before code.
2. Add `Dockerfile.services` matching `Dockerfile`'s `base` and `services` instructions verbatim (`node:22-bookworm-slim`, `pnpm@10.4.1`, `pnpm install --frozen-lockfile`, `pnpm --filter '@conversations/*' -r build`, `ENV NODE_ENV=production HOST=0.0.0.0`, `USER node`, `CMD ["node", "apps/api/dist/index.js"]`), excluding `apps/web`, `apps/widget`, `packages/backend`, and all secrets/build ARGs.
3. Extend `scripts/test/deployment-packaging.test.mjs` to assert exact instruction parity on both `base` and `services` stages between `Dockerfile` and `Dockerfile.services`, plus zero build ARGs, non-root `USER node`, `NODE_ENV=production`, and secret/package exclusion checks.
4. Update `apps/api/src/auth.ts` so `loadAuthConfig` accepts `issuer === url.origin || issuer === url.origin + "/__clerk"` (with `url.protocol === "https:"`, no credentials, no search/hash), and add positive/negative unit and real-JWT tests in `apps/api/test/identity.test.mjs`.
5. Run builds, typechecks, lint, native tests, Linux gate tests, independent Spec/Standards reviews, separate free Command Code review, and hosted CI on exact head before normal merge.

## Validation

- [x] Specification and plan reviewed and accepted before implementation.
- [x] `Dockerfile.services` matches `Dockerfile`'s `services` stage verbatim, excludes frontend/widget/legacy packages and secrets, and passes static packaging tests while `Dockerfile` keeps `web` as its final stage.
- [x] `loadAuthConfig` and `authenticateBearer` accept an exact HTTPS `/__clerk` proxy issuer, reject malformed/trailing-slash/extra-path/query/fragment/HTTP/credential variants, and enforce exact `claims.iss === config.issuer`.
- [x] Service builds, typechecks, lint, unit/integration tests, and packaging/gate tests pass on exact source.
- [ ] PR media, independent/free-model reviews, and required exact-head checks gate normal merge.

## Risks / unknowns

- `Dockerfile.services` duplicates 19 lines of `Dockerfile`'s `services` stage; adding an exact instruction-parity test in `scripts/test/deployment-packaging.test.mjs` prevents silent drift between the two files.
- Allowing `/__clerk` in `CLERK_JWT_ISSUER_DOMAIN` must not loosen issuer matching into prefix matching; runtime verification continues to enforce exact `claims.iss === config.issuer`.

## Notes

Sequenced after merged PR #72 (`af490ea4c43033070eddf1d19e86af07d5406d30`) ahead of the cardless `$0` Railway Trial preview + Vercel Hobby deployment rehearsal.
Functional commit `cafe2dbccd41d75cccfd034dab8f13d3d4e58b08` passed build/typecheck/lint/gate-lint, `scripts/test/deployment-packaging.test.mjs` (7/7), `apps/api/test/identity.test.mjs` (6/6), real local Docker image build verification of `Dockerfile.services` (`USER node`, Node 22, all 4 dist entrypoints present, web/widget/backend excluded), independent Spec (`PASS`), independent Standards (`PASS`), and separate free Command Code (`APPROVE`).
The final validation item remains unchecked in this pre-merge closeout commit until exact-head closeout reviews, final hosted CI, and normal merge complete; `#26`, `#24`, `#15`, and permanent Railway Free verification remain explicitly open pending actual hosted deployment and operator verification receipts.

## Follow-ups

Tracked as `#26`, `#24`, and `#15` (all remaining open, along with permanent Railway Free verification, pending actual hosted deployment and operator verification receipts): Railway preview deployment, Vercel Hobby production deployment, Clerk `/__clerk` proxy verification, and end-to-end hosted rehearsal.
