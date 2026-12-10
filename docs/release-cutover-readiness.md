# Slice 1 release cutover readiness

This cutover record starts from main at `39757767249e574fd7ba4ca3e25afaec3f209126` for [issue #26](https://github.com/justin212407/Conversations/issues/26).
The owner chose a fresh PostgreSQL workspace and retention of the legacy widget during the transition.
Existing Convex data is outside the cutover and stays in place.

## Personal workspace

A tracked-file search across `apps/web`, its internal shared/UI dependencies, and the API, worker, and realtime services found no Convex client imports, generated bindings, backend package imports, or support-session logic.
The web manifest depends on the shared contracts and UI packages.
The app uses Clerk with the API client in `apps/web/modules/workspace/api.ts` and the workspace session in `apps/web/modules/workspace/session.tsx`.
The legacy `/plugins/vapi` and `/org-selection/*` URLs are redirect shims to `/conversations`.
Keep the redirects for existing links.

Root `package.json` routine entrypoints are now scoped to the current product targets (`@conversations/*` and `web`):

- `pnpm build` runs `turbo build --filter='@conversations/*' --filter=web`.
- `pnpm dev` runs `pnpm services:build && turbo dev --filter='@conversations/*' --filter=web`.
- `pnpm lint` runs `pnpm services:lint && pnpm --filter web lint`.
- `pnpm typecheck` runs `pnpm services:typecheck && pnpm --filter web typecheck`.
- `pnpm format` runs `turbo format --filter='@conversations/*' --filter=web`.

`scripts/test/product-entrypoints.test.mjs` verifies the root manifests, real `turbo run build --dry=json` and `turbo run dev --dry=json` task graphs, absence of `widget`, `@workspace/backend`, `@workspace/math`, and any `convex` invocation from product graphs, retention of `/plugins/vapi` and `/org-selection` redirects, and retention of `pnpm legacy:test` and workspace audit membership.
The service workflow already scopes service and web builds explicitly, runs `pnpm services:gate-test` (which includes `product-entrypoints.test.mjs`), and invokes `pnpm legacy:test` separately.

## Retained widget and backend

`apps/widget/components/theme-provider.tsx` initializes the Convex client from `NEXT_PUBLIC_CONVEX_URL` at module scope.
The widget uses the generated backend bindings and Convex document IDs through its TypeScript alias.
The legacy app needs its own configuration for runtime operation.
Keep its generated bindings, lockfile importers, and dependency audit coverage.

| Widget caller                 | Retained Convex interface                                                                                                                                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `widget-loading-screen.tsx`   | `organizations.validate` checks the organization. `contactSessions.validate` returns validity and the session or a reason.                                                                                        |
| `widget-auth-screen.tsx`      | `contactSessions.create` returns a Convex contact-session ID and computes expiry server-side using the retained `24 * 60 * 60 * 60` ms (`5,184,000` ms) constant, ignoring the client `expiresAt` argument.       |
| `widget-selection-screen.tsx` | `conversations.create` returns a Convex conversation ID and initializes the support thread.                                                                                                                       |
| `widget-chat-screen.tsx`      | `conversations.getOne` returns ID, status and thread ID. `messages.getMany` returns the paginated agent message shape. `messages.create` admits a prompt through the legacy pending-recovery and generation path. |

Baseline verification before edits confirmed the recorded [merged compatibility record](../plans/security-schema-legacy.md) baseline: `pnpm legacy:test` passed (7 Vitest + 2 Node tests), `pnpm --filter @workspace/ui typecheck` reported 23 inherited diagnostics across 9 unused UI component files (and `lint` reported 0 errors, 6 warnings), and `pnpm --filter widget typecheck` plus offline `NEXT_PUBLIC_CONVEX_URL=https://synthetic.invalid pnpm --filter widget build` failed solely on `apps/widget/modules/widget/ui/components/widget-footer.tsx:27` (`TS2367`).

A minimal type-only annotation (`const screen = "selection" as "selection" | "inbox"`) in `apps/widget/modules/widget/ui/components/widget-footer.tsx` resolves `TS2367` with zero runtime or Convex contract change.
After that repair, offline checks at this branch head pass:

- `pnpm legacy:test`: 7 Vitest + 2 Node compatibility tests pass.
- `pnpm --filter widget typecheck`: 0 errors.
- `NEXT_PUBLIC_CONVEX_URL=https://synthetic.invalid NEXT_TELEMETRY_DISABLED=1 pnpm --filter widget build`: compiled and generated static pages cleanly with zero Convex CLI or network calls.
- `pnpm --filter widget lint`: 0 errors, 13 inherited warnings retained visibly.
- `pnpm --filter @workspace/ui typecheck`: 23 inherited diagnostics across 9 unused UI components remain visible and are not reported as a pass.

## Fresh PostgreSQL and release evidence

`packages/database/src/migrate-cli.ts` uses the selected `DATABASE_URL`.
The runner serializes Drizzle migrations with a PostgreSQL advisory lock.
The repository includes migrations 0000 through 0004, and schema readiness checks migration hashes and required relations.
Local Compose has a one-shot migration service and gates API and worker startup on its success.

The dedicated fresh local PostgreSQL setup, migration repeatability, empty initial workspace history, first write, restart recovery, and backup/restore rehearsals remain pending for the local operations rehearsal after this product-entrypoint cutover merges.
Deployed HTTPS/WSS, proxy, private network, secret handling, and production observability acceptance remain open under `#26` and `#24`.
