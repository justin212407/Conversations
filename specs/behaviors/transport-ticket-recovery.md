# Transport authorization after Redis recovery

PostgreSQL remains authoritative when Redis or a Redis-compatible service loses
recent writes or restores an older snapshot. Recovery never grants a second use
of a consumed history/audio ticket, revives an acknowledged released history
connection, or authorizes a different account, conversation, purpose or Origin.
These guarantees cover Redis-only rollback with the current PostgreSQL ledger;
restoring PostgreSQL itself requires a separate isolated recovery/cutover.

## Ticket and connection authority

Before returning a new ticket, retain a PostgreSQL record binding its SHA-256
digest, purpose, account/conversation, exact Origin and fixed ticket/connection
deadlines. Audio records additionally bind their voice session. Store no raw
ticket, JWT, provider credential or transcript in this ledger. Redis retains its
bounded credential-bearing delivery state and atomic removal; it cannot override
the ledger after recovery.

After the existing JWT/ownership/Origin checks, atomically consume the matching
unexpired PostgreSQL ticket at most once. Concurrent processes and restored Redis
copies cannot both succeed. A failed or uncertain consumption never retries
admission or creates a provider call. Audio consumption precedes the existing
durable voice ownership claim; a crash between them does not restore ticket use.
Fresh audio tickets may still be issued for an eligible unclaimed session.

A history connection is usable only after durable consumption and while both
its Redis grant and PostgreSQL record remain live and unreleased. Persist release
before acknowledging it, independently of Redis deletion. Rechecking a restored
released grant fails closed. Missing/unavailable authority, expired sessions or
inaccessible conversations close affected sockets through existing recovery.
Fresh connections require fresh tickets and authoritative history reconciliation.
No socket or provider is silently resumed from a snapshot.

Deadlines remain at most 60 seconds for history tickets, 30 seconds for audio
tickets, and five minutes for connection/session state, always bounded by JWT and
voice-session expiry. Expired ledger rows may be pruned in bounded batches only
after their full authorization deadline; their expired Redis copies must remain
unusable even after pruning. Issuance and redemption fail closed when PostgreSQL
is unavailable. The public REST/WebSocket contract and privacy boundaries remain
unchanged.

Apply the additive migration before admission and retire API versions that still
trust Redis alone before enabling snapshot-backed recovery. Pre-ledger tickets
and grants fail closed and require fresh issuance. Mixed old/new API versions or
rollback to an unfenced API do not establish this guarantee; stop admission and
use an isolated transport cutover rather than reactivating old grant state.

## Queue loss and replay

Redis recovery does not change durable operation identities or execution tokens.
Replaying a terminal job never repeats provider execution or history. A job lost
after acknowledged outbox delivery is not automatically resubmitted: the existing
bounded operation-expiry recovery explicitly interrupts it, and the ordinary
user retry allocates its documented new identity. Do not reinterpret a snapshot
as successful job delivery or promise zero loss of ephemeral queue state.

Verify these rules with isolated real PostgreSQL/Redis fixtures and injected
snapshot rollback, concurrent redemption, released-grant restoration, terminal
job replay, acknowledged-job loss and actual socket recovery. Provider-specific
Valkey TLS, persistence settings and recovery bounds remain deployment evidence,
separate from these local guarantees.
