# Application database transaction ownership

## Scope and invariant

The application store owns every checked-out PostgreSQL client from acquisition through transaction start, callback execution, completion and release. A failed transaction-control acknowledgement must not strand that client, exhaust the pool, or allow another request to inherit an open or uncertain transaction. This applies to the shared account/conversation/text/voice/outbox store; it does not change the versioned domain or HTTP/event contracts.

A transaction is not successful until its commit is confirmed. The application never repeats a transaction callback or mutation automatically to hide a connection/control failure. A failed commit may have reached PostgreSQL; report the failure honestly and preserve existing request/receipt reconciliation rather than inventing a rollback or success.

## Lifecycle

- Acquisition failure runs no callback and releases no client that was never acquired.
- The ownership guard includes BEGIN itself, including rejection after the server has started the transaction. Failure during start discards the connection; it cannot escape an outer release guard.
- After a successful start, execute the callback once on that leased client and preserve existing typed query and nested/savepoint behavior. Nested work cannot acquire a second pooled client or release its parent's lease.
- Successful commit releases a healthy client once for reuse. A transaction that did not commit cannot return a success value merely because a control command completed without the expected transaction outcome.
- A callback failure attempts rollback. Confirmed rollback may release a healthy connection. Failed or uncertain cleanup discards it. The original thrown value remains the primary failure even if rollback also fails; cleanup errors cannot erase it.
- Commit failure remains a failure, with bounded best-effort cleanup and connection discard when the outcome is uncertain. Rollback failure cannot return an open connection to the pool.
- Every acquired client is released or destroyed exactly once, preserving existing connection/query bounds. No cleanup path leaves a checked-out lease behind.

## Integration and privacy

Use a shared application-owned boundary for store transactions; do not patch installed dependency files, global driver/ORM prototypes or unrelated pools. Preserve existing transaction configuration, account/owned-conversation locking, operation fences, stable identities, transactional outbox, worker semantics and public types. Existing migrations retain their independently owned lifecycle.

Driver details, credentials and connection strings stay private. Domain/HTTP failures continue through the existing fixed-error boundary. There is no provider retry, recording, paid fallback, schema migration or legacy-data mutation in this change.

## Verification

Inject failures at the actual store/pool transaction boundary, including a BEGIN acknowledgement lost after PostgreSQL accepts it. With a one-client pool, the next request must acquire a client and succeed after the failed operation, and no abandoned transaction may remain. Cover callback failure, successful/failed rollback, commit acknowledgement failure, callback execution count, healthy reuse and existing nested behavior. Confirm existing account/conversation/voice/context/outbox/API/worker tests still pass. Keep synthetic fixtures isolated from the owner's live database.
