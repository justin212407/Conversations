# Gemini voice storage invariants

## Session ledger

One voice session references exactly one existing `kind=voice` operation and the same owned conversation/account. Its stable identity is the operation/session ID. Admission stores an account-scoped request UUID and hash, fixed join/absolute deadlines, state `starting | active | ending | ended | failed | interrupted`, nullable safe failure and one server execution/ownership token. A terminal session has a terminal operation; text-message pointers are nullable for voice and no text-generation handoff exists.

The existing active-operation uniqueness constraint and owned-conversation transaction lock remain authoritative across text/voice, conversation lifecycle mutation and concurrent API processes. Context admission checks every completed message in order against existing bounds. Global account/request identity cannot be reused for a different conversation/shape, even after the earlier command ended. Exact start/end/replay preserves identities.

Only a still-starting, unexpired session can acquire its first audio-owner token. Replayed/parallel ticket redemption cannot create another owner or provider connection. Token/expiry/session-state checks fence all subsequent activity and completion mutations. The absolute deadline is fixed rather than renewed by traffic. Pending/ending records survive process restart and are recovered explicitly; loss of in-memory maps does not release admission.

## Activity and message ledger

Each registered activity has a session-local increasing ordinal, client request identity, stable server receipt, stable user/assistant message IDs and state `receiving | processing | completed | failed | interrupted`. Unique session/request and session/ordinal constraints distinguish equal utterances and deduplicate replay. Hashes may validate payload consistency; they are not turn identities. Session and message foreign keys enforce conversation association.

Register the activity and pending message pair atomically. Pending messages may have empty text, but completed transcripts must pass existing nonempty/Unicode/context/output bounds. A new activity interrupts any unresolved prior pair under the same lock before allocating the next ordered pair. A completed prior user remains completed when its assistant is interrupted.

The registration transaction fences/settles the predecessor and returns an immutable prior-completed-context snapshot before the new pending pair. Stream current PCM to its fresh response epoch while capturing; a successful request-scoped ASR result after input end completes the registered user exactly once with transactional message/outbox events. Provisional model output may precede that commit; normal assistant completion may not. No ASR/provider I/O holds the transaction open. Stale tokens, terminal/expired sessions, interrupted activities or mismatched receipts cannot write delayed results.

A normal assistant commit requires its already completed authoritative user, registered response epoch, trusted provider-final transcript and the exact final-frame playback-drain acknowledgement. The acknowledgement carries no message content. Duplicate matching completion appends no message/event; conflicting duplicate results fail safely. Interruption/failure preserves already committed history and records unresolved messages honestly, with terminal outbox events in the same transaction. Generic trusted-adapter writes cannot bypass the voice ownership fence.

## Ending and recovery

Ending retains the active operation until the owner confirms resource settlement or the absolute deadline allows interruption recovery. Cross-process requests observe durable ending state; they never assume another process has no live connection merely because the local map is empty. The active owner periodically checks state/ownership and stops on cancellation, access loss or dependency failure.

A bounded expiry sweep serializes with normal activity/end/finalization, interrupts unresolved pairs and terminates expired operations without rewriting completed messages. New admission remains excluded until that terminal transition. Recovery and late callbacks cannot finalize a newer session. The fixed deadline also bounds browser media and local provider/request owners when storage is unavailable.

Existing ordered history, snapshot/checkpoint, durable event relay and replay remain in use. No audio, key, ticket, provider handle, socket URL or raw provider body is stored in the ledger. Synthetic deterministic store tests and separate actual application voice proof are both required before acceptance.
