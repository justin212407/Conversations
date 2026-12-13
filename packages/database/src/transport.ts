import {
  and,
  eq,
  ne,
  inArray,
  isNotNull,
  isNull,
  lt,
  gt,
  sql,
} from "drizzle-orm"
import { withOwnedConversation, type Database } from "./access.js"
import { InvalidInput, isUuid } from "./errors.js"
import { conversations, transportTickets } from "./schema.js"

export interface TransportTicket {
  ticketHash: string
  purpose: "history" | "audio"
  accountId: string
  conversationId: string
  origin: string
  voiceSessionId: string | null
  ticketExpiresAt: Date
  expiresAt: Date
}

type ConnectionScope = Pick<
  TransportTicket,
  "accountId" | "conversationId" | "origin" | "expiresAt"
>

/** Redis recovery cannot reverse this PostgreSQL authorization history. */
export class TransportTickets {
  constructor(private readonly db: Database) {}

  async issue(ticket: TransportTicket): Promise<void> {
    if (
      !/^[a-f0-9]{64}$/.test(ticket.ticketHash) ||
      !["history", "audio"].includes(ticket.purpose) ||
      !ticket.origin ||
      (ticket.purpose === "audio"
        ? !isUuid(ticket.voiceSessionId)
        : ticket.voiceSessionId !== null) ||
      !Number.isFinite(ticket.ticketExpiresAt.getTime()) ||
      !Number.isFinite(ticket.expiresAt.getTime()) ||
      ticket.ticketExpiresAt > ticket.expiresAt
    )
      throw new InvalidInput()
    await withOwnedConversation(
      this.db,
      ticket.accountId,
      ticket.conversationId,
      async (tx) => {
        // Retain consumption/release until all bound authorization has expired.
        // SKIP LOCKED bounds concurrent issuers without a global cleanup lock.
        const expired = await tx
          .select({ id: transportTickets.id })
          .from(transportTickets)
          .where(lt(transportTickets.expiresAt, sql`clock_timestamp()`))
          .orderBy(transportTickets.expiresAt, transportTickets.id)
          .limit(100)
          .for("update", { skipLocked: true })
        if (expired.length)
          await tx.delete(transportTickets).where(
            inArray(
              transportTickets.id,
              expired.map((row) => row.id)
            )
          )
        await tx.insert(transportTickets).values(ticket)
      }
    )
  }

  async consume(ticket: TransportTicket): Promise<string | undefined> {
    return withOwnedConversation(
      this.db,
      ticket.accountId,
      ticket.conversationId,
      async (tx) => {
        const [consumed] = await tx
          .update(transportTickets)
          .set({ consumedAt: sql`clock_timestamp()` })
          .where(
            and(
              eq(transportTickets.ticketHash, ticket.ticketHash),
              eq(transportTickets.purpose, ticket.purpose),
              eq(transportTickets.accountId, ticket.accountId),
              eq(transportTickets.conversationId, ticket.conversationId),
              eq(transportTickets.origin, ticket.origin),
              ticket.voiceSessionId === null
                ? isNull(transportTickets.voiceSessionId)
                : eq(transportTickets.voiceSessionId, ticket.voiceSessionId),
              eq(transportTickets.ticketExpiresAt, ticket.ticketExpiresAt),
              eq(transportTickets.expiresAt, ticket.expiresAt),
              gt(transportTickets.ticketExpiresAt, sql`clock_timestamp()`),
              gt(transportTickets.expiresAt, sql`clock_timestamp()`),
              isNull(transportTickets.consumedAt),
              isNull(transportTickets.releasedAt)
            )
          )
          .returning({ id: transportTickets.id })
        return consumed?.id
      }
    )
  }

  async active(connectionId: string, scope: ConnectionScope): Promise<boolean> {
    if (!isUuid(connectionId)) return false
    const [record] = await this.db
      .select({ id: transportTickets.id })
      .from(transportTickets)
      .innerJoin(
        conversations,
        eq(conversations.id, transportTickets.conversationId)
      )
      .where(
        and(
          eq(transportTickets.id, connectionId),
          eq(transportTickets.purpose, "history"),
          eq(transportTickets.accountId, scope.accountId),
          eq(transportTickets.conversationId, scope.conversationId),
          eq(conversations.accountId, scope.accountId),
          ne(conversations.status, "deleted"),
          eq(transportTickets.origin, scope.origin),
          eq(transportTickets.expiresAt, scope.expiresAt),
          gt(transportTickets.expiresAt, sql`clock_timestamp()`),
          isNotNull(transportTickets.consumedAt),
          isNull(transportTickets.releasedAt)
        )
      )
      .limit(1)
    return !!record
  }

  async release(connectionId: string): Promise<void> {
    if (!isUuid(connectionId)) throw new InvalidInput()
    await this.db
      .update(transportTickets)
      .set({
        releasedAt: sql`coalesce(${transportTickets.releasedAt}, clock_timestamp())`,
      })
      .where(
        and(
          eq(transportTickets.id, connectionId),
          eq(transportTickets.purpose, "history")
        )
      )
  }
}
