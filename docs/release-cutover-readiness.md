# Slice 1 release cutover readiness

This source audit covers main at `39757767249e574fd7ba4ca3e25afaec3f209126` for [issue #26](https://github.com/justin212407/Conversations/issues/26). The owner chose a fresh PostgreSQL workspace and retention of the legacy widget during the transition. Existing Convex data is outside the cutover and stays in place.

## Personal workspace

A tracked-file search across `apps/web`, its internal shared/UI dependencies and the API, worker and realtime services found no Convex client imports, generated bindings, backend package imports or support-session logic. The web manifest depends on the shared contracts and UI packages. The app uses Clerk with the API client in `apps/web/modules/workspace/api.ts` and the workspace session in `apps/web/modules/workspace/session.tsx`. The legacy `/plugins/vapi` and `/org-selection/*` URLs are redirect shims to `/conversations`. Keep the redirects for existing links.

The root `package.json` still runs unfiltered `turbo build` and `turbo dev`. `turbo.json` includes upstream builds, and the widget declares `@workspace/backend` as a dependency. The backend's `build` and `dev` scripts run `convex dev --until-success` and `convex dev`, respectively. The product task graph is the remaining local cutover seam. The service workflow already scopes service and web builds explicitly and invokes `pnpm legacy:test` separately. Scope the routine root commands and review the offline legacy verification entry points before running builds.

## Retained widget and backend

`apps/widget/components/theme-provider.tsx` initializes the Convex client from `NEXT_PUBLIC_CONVEX_URL` at module scope. The widget uses the generated backend bindings and Convex document IDs through its TypeScript alias. The legacy app needs its own configuration for runtime operation. Keep its generated bindings, lockfile importers and dependency audit coverage.

| Widget caller                 | Retained Convex interface                                                                                                                                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `widget-loading-screen.tsx`   | `organizations.validate` checks the organization. `contactSessions.validate` returns validity and the session or a reason.                                                                                        |
| `widget-auth-screen.tsx`      | `contactSessions.create` returns a Convex contact-session ID and computes a 24-hour expiry server-side.                                                                                                           |
| `widget-selection-screen.tsx` | `conversations.create` returns a Convex conversation ID and initializes the support thread.                                                                                                                       |
| `widget-chat-screen.tsx`      | `conversations.getOne` returns ID, status and thread ID. `messages.getMany` returns the paginated agent message shape. `messages.create` admits a prompt through the legacy pending-recovery and generation path. |

The [merged compatibility record](../plans/security-schema-legacy.md) reports passing offline backend types and fixtures, 23 inherited shared UI diagnostics and a widget typecheck/build failure at `apps/widget/modules/widget/ui/components/widget-footer.tsx` (TS2367). This source audit does not rerun those checks. The current widget build and any narrowly scoped repair need separate verification. `pnpm legacy:test` covers backend compatibility with local fixtures. Widget verification should use isolated synthetic build configuration and the exact source under review.

## Fresh PostgreSQL and release evidence

`packages/database/src/migrate-cli.ts` uses the selected `DATABASE_URL`. The runner serializes Drizzle migrations with a PostgreSQL advisory lock. The repository includes migrations 0000 through 0004, and schema readiness checks migration hashes and required relations. Local Compose has a one-shot migration service and gates API and worker startup on its success. These are source-level observations.

Verify the agreed dedicated empty database, migration application and repeatability, empty initial workspace history, and first write followed by reload and restart recovery. Preserve the PostgreSQL records if a compatible application revision is rolled back. The prior lifecycle checks establish feature behavior under their recorded conditions. Current local cutover and deployed HTTPS/WSS, proxy, private network, secret handling and production observability each require release-specific evidence. This audit performed no service builds, migrations, provider calls or deployment checks.
