import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { convexTest } from "convex-test"
import { defineSchema, defineTable } from "convex/server"
import { v } from "convex/values"
import { stream } from "convex-helpers/server/stream"
import { paginator } from "convex-helpers/server/pagination"
import {
  wrapDatabaseReader,
  wrapDatabaseWriter,
} from "convex-helpers/server/rowLevelSecurity"

const schema = defineSchema({
  documents: defineTable({ owner: v.string(), body: v.string() }).index(
    "by_owner",
    ["owner"]
  ),
  secrets: defineTable({ body: v.string() }),
})
const modules = import.meta.glob("./**/*.ts")

beforeEach(() =>
  vi.stubGlobal("fetch", () => {
    throw Error("External network disabled")
  })
)
afterEach(() => vi.unstubAllGlobals())

for (const [name, reader] of [
  ["stream", stream],
  ["paginator", paginator],
]) {
  test(`${name} retains owner index bounds with foreign and crafted pagination cursors`, async () => {
    const t = convexTest(schema, modules)
    await t.run(async (ctx) => {
      for (const owner of ["a", "m", "z"])
        for (let index = 0; index < 3; index++)
          await ctx.db.insert("documents", { owner, body: String(index) })
    })
    await t.run(async (ctx) => {
      const query = (owner, order) =>
        reader(ctx.db, schema)
          .query("documents")
          .withIndex("by_owner", (q) => q.eq("owner", owner))
          .order(order)
      for (const order of ["asc", "desc"]) {
        const first = await query("m", order).paginate({
          numItems: 1,
          cursor: null,
        })
        const rest = await query("m", order).paginate({
          numItems: 10,
          cursor: first.continueCursor,
        })
        expect([...first.page, ...rest.page].map((doc) => doc.body)).toEqual(
          order === "asc" ? ["0", "1", "2"] : ["2", "1", "0"]
        )
        const startOwner = order === "asc" ? "a" : "z"
        const endOwner = order === "asc" ? "z" : "a"
        const start = await query(startOwner, order).paginate({
          numItems: 1,
          cursor: null,
        })
        const end = await query(endOwner, order).paginate({
          numItems: 1,
          cursor: null,
        })
        for (const [cursor, endCursor] of [
          [start.continueCursor, end.continueCursor],
          [JSON.stringify([startOwner]), JSON.stringify([endOwner])],
        ]) {
          const result = await query("m", order).paginate({
            numItems: 10,
            cursor,
            endCursor,
          })
          expect(result.page).toHaveLength(3)
          expect(result.page.every((doc) => doc.owner === "m")).toBe(true)
        }
      }
    })
  })
}

test("default-deny RLS blocks ID-only reads and writes to a table without rules", async () => {
  const t = convexTest(schema, modules)
  const ids = await t.run(async (ctx) => ({
    secret: await ctx.db.insert("secrets", { body: "synthetic private row" }),
    allowed: await ctx.db.insert("documents", { owner: "m", body: "before" }),
  }))
  await t.run(async (ctx) => {
    const rules = {
      documents: {
        read: async (_, doc) => doc.owner === "m",
        modify: async (_, doc) => doc.owner === "m",
      },
    }
    const config = { defaultPolicy: "deny" }
    const reader = wrapDatabaseReader(ctx, ctx.db, rules, config)
    const writer = wrapDatabaseWriter(ctx, ctx.db, rules, config)
    expect(await reader.get(ids.secret)).toBeNull()
    expect(await writer.get(ids.secret)).toBeNull()
    await expect(
      writer.patch(ids.secret, { body: "changed" })
    ).rejects.toThrow()
    await expect(
      writer.replace(ids.secret, { body: "changed" })
    ).rejects.toThrow()
    await expect(writer.delete(ids.secret)).rejects.toThrow()
    expect((await ctx.db.get(ids.secret)).body).toBe("synthetic private row")
    expect((await reader.get(ids.allowed)).body).toBe("before")
    await writer.patch(ids.allowed, { body: "after" })
    expect((await reader.get(ids.allowed)).body).toBe("after")
  })
})
