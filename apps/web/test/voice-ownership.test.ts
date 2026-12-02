import assert from "node:assert/strict"
import { test } from "node:test"
import { createVoiceMediaOwner } from "../modules/workspace/voice/ownership"

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => {
    resolve = yes
  })
  return { promise, resolve }
}

test("a timed-out close remains failed until late acquisition and every actual resource join are observed", async () => {
  const owner = createVoiceMediaOwner(),
    lease = owner.claim()
  const acquisition = deferred<{ close(): Promise<void> }>(),
    cleanup = deferred<void>()
  let closes = 0
  const acquiring = lease.acquire(() => acquisition.promise)
  void acquiring.catch(() => {})
  const receipt = lease.close()
  await assert.rejects(receipt)
  assert.equal(owner.snapshot(), "failed")
  assert.throws(() => owner.claim())
  acquisition.resolve({
    close: async () => {
      closes++
      await cleanup.promise
    },
  })
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(closes, 1)
  assert.equal(owner.snapshot(), "failed")
  assert.throws(() => owner.claim())
  cleanup.resolve()
  await assert.rejects(acquiring)
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(owner.snapshot(), "free")
  // Later proof cannot retroactively turn the original bounded failure into success.
  await assert.rejects(receipt)
  const next = owner.claim()
  await next.acquire(async () => ({ close: async () => {} }))
  await next.close()
  assert.equal(owner.snapshot(), "free")
})
