# Architecture

## Slice 1 boundary

The primary product is a personal developer workspace in `apps/web`. Accounts own conversations and messages directly. Projects/files/context are Slice 4; agent runs/tools/approvals are Slice 5. The old `apps/widget` and Convex code remain isolated during migration and are retired only when their replacements are verified.

The user chose a fresh PostgreSQL workspace on 2026-10-28. Existing Convex data must remain untouched; Slice 1 has no import or deletion job against Convex.

## Release cutover

The personal workspace uses Clerk and the application REST and WebSocket contracts.
It builds and runs with PostgreSQL, Redis, and the selected provider configuration, independently of Convex configuration, generated clients, and support-session state.
Routine workspace development and builds use the current product targets.
The retained widget and its Convex backend keep their existing interfaces and remain in the repository dependency audit and offline compatibility checks.
A Slice 1 build or verification must leave the existing Convex deployment and data untouched.

Apply the committed schema migrations to the dedicated PostgreSQL database before admitting workspace traffic.
A new workspace starts with empty conversation history.
Once the cutover admits writes, PostgreSQL remains the authority for those writes across service restarts and release rollback.

## Responsibilities

- Frontend: Next.js/React and shared UI, Clerk sign-in, REST commands/history, WebSocket application updates, and a voice-provider adapter.
- API: Fastify on Node.js/TypeScript; verifies Clerk identity, resolves personal accounts, owns authorization, conversation rules, provider ingestion, OpenAPI, and PostgreSQL transactions.
- Worker: Node.js/TypeScript with BullMQ; executes text-response generation, loads context, persists results through the shared domain layer, and emits versioned application events. It never regenerates turns already answered by the voice provider.
- Realtime: raw WebSockets; authenticates subscriptions, handles heartbeats and reconnect, and delivers events. It makes no conversation business decisions and does not write conversation tables.
- PostgreSQL/Drizzle: authoritative conversation history, identities, operations, and reliable event/job handoff state. Migrations are explicit and repeatable.
- Redis: ephemeral coordination, realtime fan-out, and BullMQ. Final history never depends on a Redis-only record.

Browser-safe contracts live separately from server-only infrastructure. No voice SDK or database client belongs in the browser-safe contract package.

Realtime has no PostgreSQL client or conversation writes. The API owns ticket redemption, periodic signed-session/access checks, consistent history checkpoints and durable-event relay. API/realtime share only a server-side internal service secret; browser transports receive opaque one-use tickets and versioned application data. Redis interruption invalidates socket continuity and forces subscribe-before-snapshot recovery.

## Response ownership

Text prompts are API-owned commands executed by the worker behind an AI-provider interface. Gemini Live is the selected voice response provider after the owner's authorized free-tier investigation; the worker never generates a duplicate reply for a voice turn. The API owns the private authenticated provider connection and ingestion of its events through an application adapter. Browser audio/captions cannot authorize completed transcript writes. Credentials and provider handles remain server-only.

A voice session belongs to an account-owned conversation before use and shares the existing operation fence with text. New sessions receive the complete ordered persisted completed context. Application-owned session/activity/turn identity distinguishes repeated equal utterances; provider text hashes and absent transcript IDs do not supply identity. Completed messages and their ordered outbox events remain API/PostgreSQL transactions. Realtime stays database-free.

The [real Gemini probe](../docs/gemini-live-probe.md) proves controlled provider audio/transcription, repeated utterances, manual interruption and fresh-session context only. The [Gemini voice contract](behaviors/gemini-voice.md) adds request-scoped server ASR for durable user attribution and a fresh directly owned Live connection for each audio reply. Continuous browser VAD segments bounded PCM; the application session persists across provider response epochs. Native unordered input captions are never final user authority. The server requires provider-final output and an exact playout-drain acknowledgement before normal assistant completion, without claiming proof of human hearing. Interrupted/unresolved tails stay excluded from completed context. The [implementation DAG](../plans/gemini-live.md) owns persistence, provider, relay, workspace and actual acceptance stages. No Vapi callback/snapshot/final-report mapping is inherited. #40 closes only after verified merged application acceptance; #44/#45 stay blocked until then.

Use the explicitly verified Free Tier Developer API project/model, with no billing activation or paid fallback. Quota failure is visible and leaves text available. The probe's temporary local JSON history and provider resumption handles never replace PostgreSQL recovery. [Official Live capabilities](https://aistudio.google.com/docs/live-api/capabilities) and the [source audit](../docs/gemini-live-contract-audit.md) document observed guarantees and limits.

## Operations

Use Docker Compose locally with persistent PostgreSQL and Redis volumes and independently runnable frontend/API/worker/realtime processes. Railway is the initial deployment target; provisioning and deployment evidence belong to #26 and require the actual account/configuration. No cloud deployment is claimed by this specification.

Use structured Pino logs, OpenTelemetry traces, and Prometheus metrics. Local trace/metric collectors are introduced with #24. Correlation follows HTTP requests, jobs, provider calls, and application events. Tokens, database URLs, secrets, and transcript contents are excluded from default logs.

## Principles

- A displayed completed turn must survive a browser reload.
- Account ownership is enforced at the API and subscription boundaries, even without teams.
- Reconnect recovers authoritative history; duplicate delivery must not duplicate a turn.
- Preserve the working frontend foundation while moving domain behavior behind explicit service contracts.
- Keep provider-specific behavior behind adapters and distinguish implemented behavior from planned behavior in all status reports.
