# Conversations

Conversations is a voice-first AI workspace for individual developers. Sign in, create a conversation, speak or type, then reopen it with durable history and context.

The core conversation implementation is merged. The hosted preview passed generated speech, durable context and text continuation. The Railway backends pause between Trial rehearsals. The physical retest of saved voice completion, intermittent hosted readiness and recurring no-payment hosting remain open.

## Architecture

```mermaid
flowchart LR
  Browser[Next.js + Clerk] -->|REST + voice WSS| API[API]
  Browser -->|history WSS| Realtime[Realtime]
  Realtime -->|private authorization| API
  API --> PostgreSQL[(PostgreSQL / Drizzle)]
  Worker[BullMQ worker] --> PostgreSQL
  API --> Valkey[(Redis / Valkey)]
  Worker --> Valkey
  Realtime --> Valkey
  API -->|voice adapter| Gemini[Gemini Free Tier]
  Worker -->|text adapter| Gemini
```

PostgreSQL owns completed history, operations and one-use-ticket consumption. Redis coordinates jobs and live delivery; Redis rollback cannot make completed operations run again. The API owns voice ingestion and server-side provider credentials. Realtime stays database-free, and the worker does not generate duplicate voice replies.

The personal workspace is independent of Convex. The legacy widget remains isolated for compatibility, and existing Convex data are preserved.

## Hosted preview and evidence

- [Preview frontend](https://conversations-slice1.vercel.app): sign-in can load while API/voice services are paused.
- [Dated hosted checks and remaining release gates](docs/hosted-preview-evidence.md).
- [Deploy, migrate, resume/pause, rollback and recovery procedures](docs/hosted-preview-operations.md).
- [Cardless hosting research, measured usage and entitlement gates](docs/free-hosting-options.md).
- [Recorded hosted text/OAuth-entry flow](https://github.com/justin212407/Conversations/pull/74#issuecomment-7816418996).

The Trial rehearsals verified text, security boundaries, diagnostics, controlled restarts and isolated database restore. In the December 23 generated-speech retest, the browser clicked Stop as soon as it sent each playback acknowledgement. Both replies stayed completed through reload and reopen, and the conversation continued in text. [Hosted preview evidence](docs/hosted-preview-evidence.md) · [Local voice acceptance](docs/gemini-voice-acceptance.md)

## Project tracking

- [Slice 1 parent issue and sub-issues](https://github.com/justin212407/Conversations/issues/15)
- [Slice 1 work index and progress workflow](docs/slice-1.md)
- [Product and architecture decisions](docs/decisions.md)
- [Project report](docs/project-report.md)

## Service development

Start with the [local development guide](docs/development.md) for Node/pnpm, scoped environment configuration, migrations, Docker Compose and verification commands. Keep credentials in local/provider secret stores. The [workspace guide](docs/workspace.md), [realtime contract](docs/realtime.md), [local operations](docs/local-operations.md) and [observability guide](docs/observability.md) explain the implementation and its failure/recovery boundaries.

Response caching/rate limiting, advanced queue tooling, project files/context and agent orchestration belong to later slices.

## UI development

This is a Next.js monorepo template with shadcn/ui.

## Adding components

To add components to your app, run the following command at the root of your `web` app:

```bash
pnpm dlx shadcn@latest add button -c apps/web
```

This will place the ui components in the `packages/ui/src/components` directory.

## Using components

To use the components in your app, import them from the `ui` package.

```tsx
import { Button } from "@workspace/ui/components/button"
```
