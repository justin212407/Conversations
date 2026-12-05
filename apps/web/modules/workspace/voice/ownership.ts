/** Browser I/O ownership outlives React stores, selections and account providers. */
export type VoiceMediaPhase =
  | "free"
  | "opening"
  | "active"
  | "closing"
  | "failed"
export const MEDIA_CLEANUP_FAILURE =
  "Voice audio cleanup could not be confirmed. Wait for it to finish or reload this page before starting voice again."
export const MEDIA_BUSY =
  "Voice audio is still active on this page. Stop it before starting another voice session."

export interface VoiceMediaLease {
  /** Register before another await can hide an allocated resource. Close is idempotent. */
  own(close: () => Promise<void>): void
  /** Tracks the original acquisition, including permission resolving after cancellation. */
  acquire<T extends { close(): Promise<void> }>(
    open: () => Promise<T>
  ): Promise<T>
  close(): Promise<void>
}
export type VoiceMediaOwner = ReturnType<typeof createVoiceMediaOwner>

export function createVoiceMediaOwner() {
  const listeners = new Set<() => void>()
  let phase: VoiceMediaPhase = "free"
  let current: VoiceMediaLease | undefined
  function publish(value: VoiceMediaPhase) {
    phase = value
    // A replaced/subscribing view cannot interfere with the I/O owner's outcome.
    for (const listener of [...listeners]) {
      try { listener() } catch { /* Ownership remains observable through snapshot. */ }
    }
  }
  return {
    snapshot: () => phase,
    owns: (lease: VoiceMediaLease | undefined) => !!lease && current === lease,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    claim(): VoiceMediaLease {
      if (current)
        throw new Error(phase === "failed" ? MEDIA_CLEANUP_FAILURE : MEDIA_BUSY)
      let acquiring = false,
        acquisitionSettled = false,
        stopping = false,
        failed = false,
        timedOut = false
      let receipt: Promise<void> | undefined
      let resolveJoined!: () => void, rejectJoined!: (error: Error) => void
      const joined = new Promise<void>((resolve, reject) => {
        resolveJoined = resolve
        rejectJoined = reject
      })
      void joined.catch(() => {})
      const resources = new Map<
        () => Promise<void>,
        "new" | "pending" | "joined" | "failed"
      >()
      function observed() {
        if (current !== lease) return
        if (failed) {
          publish("failed")
          return
        }
        if (
          stopping &&
          acquisitionSettled &&
          [...resources.values()].every((state) => state === "joined")
        ) {
          current = undefined
          resolveJoined()
          publish("free")
        } else
          publish(
            timedOut
              ? "failed"
              : stopping
                ? "closing"
                : acquisitionSettled
                  ? "active"
                  : "opening"
          )
      }
      function closeResource(close: () => Promise<void>) {
        if (resources.get(close) !== "new") return
        resources.set(close, "pending")
        let work: Promise<void>
        try {
          work = close()
        } catch {
          work = Promise.reject(new Error(MEDIA_CLEANUP_FAILURE))
        }
        void Promise.resolve(work).then(
          () => {
            resources.set(close, "joined")
            observed()
          },
          () => {
            resources.set(close, "failed")
            failed = true
            rejectJoined(new Error(MEDIA_CLEANUP_FAILURE))
            observed()
          }
        )
      }
      const lease: VoiceMediaLease = {
        own(close) {
          if (!resources.has(close)) resources.set(close, "new")
          if (stopping) closeResource(close)
        },
        async acquire(open) {
          if (acquiring) throw new Error("Voice acquisition already started")
          acquiring = true
          try {
            if (stopping) throw new Error("Voice acquisition cancelled")
            const resource = await open()
            lease.own(resource.close)
            if (stopping) throw new Error("Voice acquisition cancelled")
            return resource
          } catch (error) {
            void lease.close().catch(() => {})
            throw error
          } finally {
            acquisitionSettled = true
            observed()
          }
        },
        close() {
          if (receipt) return receipt
          stopping = true
          // Registering a late permission resource after this snapshot closes it too.
          for (const close of [...resources.keys()]) closeResource(close)
          observed()
          let timer: ReturnType<typeof setTimeout> | undefined
          receipt = Promise.race([
            joined,
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                // Timeout is evidence of an unjoined owner, not permission to release.
                timedOut = true
                observed()
                reject(new Error(MEDIA_CLEANUP_FAILURE))
              }, 2000)
            }),
          ]).finally(() => clearTimeout(timer))
          void receipt.catch(() => {})
          return receipt
        },
      }
      current = lease
      publish("opening")
      return lease
    },
  }
}

// One owner per document/runtime, including development module replacement.
// The registry contains no account, caption, credential or persistent state.
const slot = Symbol.for("conversations.voice-media-owner.v1")
export function documentVoiceMediaOwner(): VoiceMediaOwner {
  let registry = Reflect.get(globalThis, slot) as
    | WeakMap<object, VoiceMediaOwner>
    | undefined
  if (!registry) {
    registry = new WeakMap()
    Object.defineProperty(globalThis, slot, { value: registry })
  }
  const document = globalThis.document ?? globalThis
  let owner = registry.get(document)
  if (!owner) {
    owner = createVoiceMediaOwner()
    registry.set(document, owner)
  }
  return owner
}
