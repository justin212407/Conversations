import { createHash, randomUUID } from "node:crypto"
import { and, asc, eq, inArray, lte, or, sql } from "drizzle-orm"
import {
  VOICE_LIMITS,
  generationFailureSchema,
  type GenerationFailure,
  voiceSessionSchema,
  voiceActivitySchema,
  type VoiceSession,
  type RequestCorrelation,
} from "@conversations/shared"
import {
  withOwnedConversation,
  type Database,
  type Transaction,
} from "./access.js"
import {
  admission,
  appendMessages,
  uniqueRequestConflict,
  validateContent,
} from "./commands.js"
import { completedContext } from "./context.js"
import { appendEvent, messageData } from "./events.js"
import {
  ConversationConflict,
  InvalidInput,
  ResourceNotFound,
  isUuid,
} from "./errors.js"
import {
  conversations,
  messages,
  operations,
  voiceActivities,
  voiceSessions,
} from "./schema.js"

type Session = typeof voiceSessions.$inferSelect
type Activity = typeof voiceActivities.$inferSelect
const terminal = (state: Session["status"]) =>
  ["ended", "failed", "interrupted"].includes(state)
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex")
const id = (value: string) => {
  if (!isUuid(value)) throw new InvalidInput()
  return value.toLowerCase()
}
const sessionData = (session: Session): VoiceSession =>
  voiceSessionSchema.parse({
    sessionId: session.id,
    operationId: session.id,
    conversationId: session.conversationId,
    status: session.status,
    joinExpiresAt: session.joinExpiresAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    failureCode: session.failureCode,
  })
const activityData = (activity: Activity) =>
  voiceActivitySchema.parse({
    activityId: activity.id,
    clientRequestId: activity.clientRequestId,
    receiptId: activity.receiptId,
    ordinal: activity.ordinal,
    userMessageId: activity.userMessageId,
    assistantMessageId: activity.assistantMessageId,
    status: activity.status,
  })
export interface VoiceResponseProof {
  content: string
  lastFrame: number
  audioBytes: number
  generationComplete: true
  turnComplete: true
  interrupted: false
}
function validateProof(proof: VoiceResponseProof) {
  if (
    !proof ||
    typeof proof !== "object" ||
    Array.isArray(proof) ||
    Object.keys(proof).sort().join() !==
      "audioBytes,content,generationComplete,interrupted,lastFrame,turnComplete" ||
    !Number.isInteger(proof.lastFrame) ||
    proof.lastFrame < 1 ||
    proof.lastFrame > 0x7fffffff ||
    !Number.isInteger(proof.audioBytes) ||
    proof.audioBytes < 2 ||
    proof.audioBytes > VOICE_LIMITS.bufferBytes ||
    proof.audioBytes % 2 ||
    proof.audioBytes < proof.lastFrame * 2 ||
    proof.audioBytes > proof.lastFrame * VOICE_LIMITS.outputFrameBytes ||
    proof.generationComplete !== true ||
    proof.turnComplete !== true ||
    proof.interrupted !== false
  )
    throw new InvalidInput()
  validateContent(proof.content, 64000)
}

const clockMilliseconds =
  sql<number>`floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint`.mapWith(
    Number
  )

async function clock(tx: Transaction) {
  const result = await tx.execute<{ milliseconds: string }>(
    sql`SELECT ${clockMilliseconds} AS milliseconds`
  )
  const milliseconds = Number(result.rows[0]?.milliseconds)
  if (!Number.isSafeInteger(milliseconds))
    throw new Error("Voice clock unavailable")
  return new Date(milliseconds)
}

/** Durable voice protocol. Only trusted API code may call owner/response methods. */
export class VoiceSessions {
  constructor(private readonly db: Database) {}

  private async scoped<T>(
    accountId: string,
    conversationId: string,
    sessionId: string,
    run: (tx: Transaction, session: Session) => Promise<T>
  ) {
    if (!isUuid(sessionId)) throw new ResourceNotFound()
    return withOwnedConversation(
      this.db,
      accountId,
      conversationId,
      async (tx) => {
        const [session] = await tx
          .select()
          .from(voiceSessions)
          .where(
            and(
              eq(voiceSessions.id, sessionId),
              eq(voiceSessions.conversationId, conversationId),
              eq(voiceSessions.accountId, accountId)
            )
          )
        if (!session) throw new ResourceNotFound()
        return run(tx, session)
      }
    )
  }
  private async owned(
    tx: Transaction,
    session: Session,
    token: string,
    playbackExpiresAt?: number
  ) {
    if (
      !isUuid(token) ||
      (session.status !== "active" &&
        !(session.status === "ending" && playbackExpiresAt !== undefined)) ||
      session.ownerToken !== token.toLowerCase()
    )
      throw new ConversationConflict()
    const [operation] = await tx
      .select({
        kind: operations.kind,
        status: operations.status,
        executionToken: operations.executionToken,
        checkedAt: clockMilliseconds,
      })
      .from(operations)
      .where(eq(operations.id, session.id))
    if (operation && !Number.isSafeInteger(operation.checkedAt))
      throw new Error("Voice clock unavailable")
    if (
      !operation ||
      operation.kind !== "voice" ||
      operation.status !== "running" ||
      operation.executionToken !== session.ownerToken ||
      Math.min(session.expiresAt.getTime(), playbackExpiresAt ?? Infinity) <=
        operation.checkedAt
    )
      throw new ConversationConflict()
  }
  private async changed(
    tx: Transaction,
    session: Session,
    correlation?: RequestCorrelation
  ) {
    await appendEvent(
      tx,
      session.conversationId,
      "voice.session.updated",
      {
        session: sessionData(session),
      },
      correlation
    )
    return sessionData(session)
  }
  async start(
    accountId: string,
    conversationId: string,
    clientRequestId: string,
    correlation?: RequestCorrelation
  ) {
    const request = id(clientRequestId),
      hash = digest({ kind: "voice" })
    const perform = () =>
      withOwnedConversation(
        this.db,
        accountId,
        conversationId,
        async (tx, conversation) => {
          const [previous] = await tx
            .select()
            .from(operations)
            .where(
              and(
                eq(operations.accountId, accountId),
                eq(operations.clientRequestId, request)
              )
            )
          if (previous) {
            if (
              previous.conversationId !== conversation.id ||
              previous.kind !== "voice" ||
              previous.requestHash !== hash
            )
              throw new ConversationConflict()
            const [session] = await tx
              .select()
              .from(voiceSessions)
              .where(eq(voiceSessions.id, previous.id))
            if (!session) throw new ConversationConflict()
            return { session: sessionData(session), replayed: true }
          }
          if (conversation.status !== "active") throw new ConversationConflict()
          const busy = await tx
            .select({ id: operations.id })
            .from(operations)
            .where(
              and(
                eq(operations.conversationId, conversation.id),
                inArray(operations.status, ["pending", "running"])
              )
            )
            .limit(1)
          if (busy.length) throw new ConversationConflict()
          await completedContext(tx, conversation.id)
          const [operation] = await tx
            .insert(operations)
            .values({
              accountId: conversation.accountId,
              conversationId: conversation.id,
              clientRequestId: request,
              requestHash: hash,
              kind: "voice",
              expiresAt: sql`clock_timestamp() + interval '5 minutes'`,
            })
            .returning()
          if (!operation) throw new Error("Voice admission failed")
          const [session] = await tx
            .insert(voiceSessions)
            .values({
              id: operation.id,
              accountId: conversation.accountId,
              conversationId: conversation.id,
              expiresAt: operation.expiresAt,
              joinExpiresAt: new Date(
                operation.expiresAt.getTime() -
                  VOICE_LIMITS.sessionMs +
                  VOICE_LIMITS.joinMs
              ),
            })
            .returning()
          if (!session) throw new Error("Voice admission failed")
          await appendEvent(
            tx,
            conversation.id,
            "operation.accepted",
            {
              operation: admission(operation),
            },
            correlation
          )
          await this.changed(tx, session, correlation)
          return { session: sessionData(session), replayed: false }
        }
      )
    try {
      return await perform()
    } catch (error) {
      // Account request identity can race under different conversation locks.
      if (uniqueRequestConflict(error)) return perform()
      throw error
    }
  }
  async get(accountId: string, conversationId: string, sessionId: string) {
    return this.scoped(
      accountId,
      conversationId,
      sessionId,
      async (_tx, session) => sessionData(session)
    )
  }
  async claim(
    accountId: string,
    conversationId: string,
    sessionId: string,
    correlation?: RequestCorrelation
  ) {
    return this.scoped(
      accountId,
      conversationId,
      sessionId,
      async (tx, session) => {
        const now = await clock(tx)
        if (
          session.status !== "starting" ||
          session.ownerToken ||
          session.joinExpiresAt <= now ||
          session.expiresAt <= now
        )
          throw new ConversationConflict()
        const executionToken = randomUUID()
        const [updated] = await tx
          .update(voiceSessions)
          .set({ status: "active", ownerToken: executionToken })
          .where(eq(voiceSessions.id, session.id))
          .returning()
        const [operation] = await tx
          .update(operations)
          .set({ status: "running", executionToken })
          .where(
            and(
              eq(operations.id, session.id),
              eq(operations.kind, "voice"),
              eq(operations.status, "pending")
            )
          )
          .returning()
        if (!updated || !operation) throw new ConversationConflict()
        await this.changed(tx, updated, correlation)
        return { session: sessionData(updated), executionToken }
      }
    )
  }
  /** Returns ending as well as active so the owner can observe cancellation. */
  async checkOwner(
    accountId: string,
    conversationId: string,
    sessionId: string,
    token: string
  ) {
    return this.scoped(
      accountId,
      conversationId,
      sessionId,
      async (tx, session) => {
        if (
          !isUuid(token) ||
          session.ownerToken !== token.toLowerCase() ||
          terminal(session.status) ||
          session.expiresAt <= (await clock(tx))
        )
          throw new ConversationConflict()
        return sessionData(session)
      }
    )
  }
  private async activity(
    tx: Transaction,
    session: Session,
    activityId: string,
    receiptId: string
  ) {
    if (!isUuid(activityId) || !isUuid(receiptId)) throw new InvalidInput()
    const [activity] = await tx
      .select()
      .from(voiceActivities)
      .where(
        and(
          eq(voiceActivities.id, activityId),
          eq(voiceActivities.sessionId, session.id),
          eq(voiceActivities.receiptId, receiptId)
        )
      )
    if (!activity) throw new ResourceNotFound()
    if (
      activity.ordinal !== session.nextActivityOrdinal ||
      ["failed", "interrupted"].includes(activity.status)
    )
      throw new ConversationConflict()
    return activity
  }
  private async message(tx: Transaction, session: Session, messageId: string) {
    const [message] = await tx
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.id, messageId),
          eq(messages.conversationId, session.conversationId)
        )
      )
    if (!message) throw new ResourceNotFound()
    return message
  }
  private async interrupt(
    tx: Transaction,
    session: Session,
    failureCode: GenerationFailure,
    state: "failed" | "interrupted",
    correlation?: RequestCorrelation
  ) {
    const activities = await tx
      .select()
      .from(voiceActivities)
      .where(
        and(
          eq(voiceActivities.sessionId, session.id),
          inArray(voiceActivities.status, ["receiving", "processing"])
        )
      )
    for (const activity of activities) {
      for (const messageId of [
        activity.userMessageId,
        activity.assistantMessageId,
      ]) {
        const [message] = await tx
          .update(messages)
          .set({ state, updatedAt: sql`clock_timestamp()` })
          .where(
            and(
              eq(messages.id, messageId),
              inArray(messages.state, ["pending", "streaming"])
            )
          )
          .returning()
        if (message)
          await appendEvent(
            tx,
            session.conversationId,
            `message.${state}`,
            {
              message: {
                ...messageData(message),
                operationId: null,
                failureCode,
              },
            },
            correlation
          )
      }
      await tx
        .update(voiceActivities)
        .set({ status: state, failureCode })
        .where(eq(voiceActivities.id, activity.id))
    }
  }
  async registerActivity(
    accountId: string,
    conversationId: string,
    sessionId: string,
    token: string,
    clientRequestId: string,
    correlation?: RequestCorrelation
  ) {
    const request = id(clientRequestId)
    return this.scoped(
      accountId,
      conversationId,
      sessionId,
      async (tx, session) => {
        await this.owned(tx, session, token)
        const [previous] = await tx
          .select()
          .from(voiceActivities)
          .where(
            and(
              eq(voiceActivities.sessionId, session.id),
              eq(voiceActivities.clientRequestId, request)
            )
          )
        if (previous)
          return {
            activity: activityData(previous),
            context: await completedContext(
              tx,
              session.conversationId,
              previous.contextCutoff
            ),
            replayed: true,
          }
        await this.interrupt(
          tx,
          session,
          "interrupted",
          "interrupted",
          correlation
        )
        const context = await completedContext(tx, session.conversationId)
        const [conversation] = await tx
          .select()
          .from(conversations)
          .where(eq(conversations.id, session.conversationId))
        if (!conversation) throw new ResourceNotFound()
        const [updated] = await tx
          .update(voiceSessions)
          .set({ nextActivityOrdinal: session.nextActivityOrdinal + 1 })
          .where(eq(voiceSessions.id, session.id))
          .returning()
        if (!updated) throw new ResourceNotFound()
        const userMessageId = randomUUID(),
          assistantMessageId = randomUUID()
        await appendMessages(
          tx,
          session.conversationId,
          [
            {
              id: userMessageId,
              role: "user",
              modality: "voice",
              content: "",
              state: "pending",
            },
            {
              id: assistantMessageId,
              role: "assistant",
              modality: "voice",
              content: "",
              state: "pending",
            },
          ],
          correlation
        )
        const [activity] = await tx
          .insert(voiceActivities)
          .values({
            sessionId: session.id,
            conversationId: session.conversationId,
            clientRequestId: request,
            ordinal: updated.nextActivityOrdinal,
            userMessageId,
            assistantMessageId,
            contextCutoff: conversation.nextMessageSequence,
          })
          .returning()
        if (!activity) throw new Error("Voice activity admission failed")
        return { activity: activityData(activity), context, replayed: false }
      }
    )
  }
  private async mutateActivity<T>(
    accountId: string,
    conversationId: string,
    sessionId: string,
    token: string,
    activityId: string,
    receiptId: string,
    run: (tx: Transaction, session: Session, activity: Activity) => Promise<T>,
    playbackExpiresAt?: number
  ) {
    return this.scoped(
      accountId,
      conversationId,
      sessionId,
      async (tx, session) => {
        await this.owned(tx, session, token, playbackExpiresAt)
        return run(
          tx,
          session,
          await this.activity(tx, session, activityId, receiptId)
        )
      }
    )
  }
  async endInput(
    accountId: string,
    conversationId: string,
    sessionId: string,
    token: string,
    activityId: string,
    receiptId: string
  ) {
    return this.mutateActivity(
      accountId,
      conversationId,
      sessionId,
      token,
      activityId,
      receiptId,
      async (tx, _session, activity) => {
        if (activity.status === "receiving") {
          const [updated] = await tx
            .update(voiceActivities)
            .set({ status: "processing" })
            .where(eq(voiceActivities.id, activity.id))
            .returning()
          if (!updated) throw new ResourceNotFound()
          return activityData(updated)
        }
        return activityData(activity)
      }
    )
  }
  private async completeIfReady(
    tx: Transaction,
    session: Session,
    activity: Activity,
    correlation?: RequestCorrelation
  ) {
    if (
      activity.status === "completed" ||
      !activity.userHash ||
      !activity.responseHash ||
      !activity.finalFrame ||
      activity.acknowledgedFrame !== activity.finalFrame
    )
      return activityData(activity)
    const user = await this.message(tx, session, activity.userMessageId)
    if (user.state !== "completed") throw new ConversationConflict()
    const [assistant] = await tx
      .update(messages)
      .set({ state: "completed", updatedAt: sql`clock_timestamp()` })
      .where(
        and(
          eq(messages.id, activity.assistantMessageId),
          eq(messages.state, "pending")
        )
      )
      .returning()
    if (!assistant) throw new ConversationConflict()
    const [updated] = await tx
      .update(voiceActivities)
      .set({ status: "completed" })
      .where(eq(voiceActivities.id, activity.id))
      .returning()
    if (!updated) throw new ResourceNotFound()
    await appendEvent(
      tx,
      session.conversationId,
      "message.completed",
      {
        message: { ...messageData(assistant), operationId: null },
      },
      correlation
    )
    return activityData(updated)
  }
  async commitUser(
    accountId: string,
    conversationId: string,
    sessionId: string,
    token: string,
    activityId: string,
    receiptId: string,
    content: string,
    correlation?: RequestCorrelation
  ) {
    validateContent(content, 64000)
    return this.mutateActivity(
      accountId,
      conversationId,
      sessionId,
      token,
      activityId,
      receiptId,
      async (tx, session, activity) => {
        const hash = digest({ content })
        if (activity.userHash) {
          if (activity.userHash !== hash) throw new ConversationConflict()
          return activityData(activity)
        }
        if (activity.status !== "processing") throw new ConversationConflict()
        // Captured input has not yet entered history; enforce full context bounds.
        await completedContext(tx, session.conversationId, undefined, content)
        const [message] = await tx
          .update(messages)
          .set({
            state: "completed",
            content,
            updatedAt: sql`clock_timestamp()`,
          })
          .where(
            and(
              eq(messages.id, activity.userMessageId),
              eq(messages.state, "pending")
            )
          )
          .returning()
        const [updated] = await tx
          .update(voiceActivities)
          .set({ userHash: hash })
          .where(eq(voiceActivities.id, activity.id))
          .returning()
        if (!message || !updated) throw new ConversationConflict()
        await appendEvent(
          tx,
          session.conversationId,
          "message.completed",
          {
            message: { ...messageData(message), operationId: null },
          },
          correlation
        )
        return this.completeIfReady(tx, session, updated, correlation)
      }
    )
  }
  /** Trusted finality proof from the private adapter; never client transcript input. */
  async sealResponse(
    accountId: string,
    conversationId: string,
    sessionId: string,
    token: string,
    activityId: string,
    receiptId: string,
    proof: VoiceResponseProof,
    correlation?: RequestCorrelation
  ) {
    validateProof(proof)
    return this.mutateActivity(
      accountId,
      conversationId,
      sessionId,
      token,
      activityId,
      receiptId,
      async (tx, session, activity) => {
        const hash = digest({
          content: proof.content,
          lastFrame: proof.lastFrame,
          audioBytes: proof.audioBytes,
          generationComplete: proof.generationComplete,
          turnComplete: proof.turnComplete,
          interrupted: proof.interrupted,
        })
        if (activity.responseHash) {
          if (activity.responseHash !== hash) throw new ConversationConflict()
          return activityData(activity)
        }
        if (activity.status !== "processing") throw new ConversationConflict()
        await tx
          .update(messages)
          .set({
            content: proof.content,
            updatedAt: sql`clock_timestamp()`,
          })
          .where(
            and(
              eq(messages.id, activity.assistantMessageId),
              eq(messages.state, "pending")
            )
          )
        const [updated] = await tx
          .update(voiceActivities)
          .set({ finalFrame: proof.lastFrame, responseHash: hash })
          .where(eq(voiceActivities.id, activity.id))
          .returning()
        if (!updated) throw new ResourceNotFound()
        return this.completeIfReady(tx, session, updated, correlation)
      }
    )
  }
  async acknowledgePlayback(
    accountId: string,
    conversationId: string,
    sessionId: string,
    token: string,
    activityId: string,
    receiptId: string,
    lastFrame: number,
    correlation?: RequestCorrelation,
    playbackExpiresAt?: number
  ) {
    if (
      !Number.isInteger(lastFrame) ||
      lastFrame < 1 ||
      lastFrame > 0x7fffffff ||
      (playbackExpiresAt !== undefined &&
        !Number.isSafeInteger(playbackExpiresAt))
    )
      throw new InvalidInput()
    return this.mutateActivity(
      accountId,
      conversationId,
      sessionId,
      token,
      activityId,
      receiptId,
      async (tx, session, activity) => {
        if (
          !activity.responseHash ||
          activity.finalFrame !== lastFrame ||
          activity.status === "receiving" ||
          (session.status === "ending" && !activity.userHash)
        )
          throw new ConversationConflict()
        if (activity.acknowledgedFrame === lastFrame)
          return activityData(activity)
        const [updated] = await tx
          .update(voiceActivities)
          .set({ acknowledgedFrame: lastFrame })
          .where(eq(voiceActivities.id, activity.id))
          .returning()
        if (!updated) throw new ResourceNotFound()
        return this.completeIfReady(tx, session, updated, correlation)
      },
      playbackExpiresAt
    )
  }
  async failActivity(
    accountId: string,
    conversationId: string,
    sessionId: string,
    token: string,
    activityId: string,
    receiptId: string,
    failure: GenerationFailure,
    correlation?: RequestCorrelation
  ) {
    const parsed = generationFailureSchema.safeParse(failure)
    if (!parsed.success) throw new InvalidInput()
    return this.mutateActivity(
      accountId,
      conversationId,
      sessionId,
      token,
      activityId,
      receiptId,
      async (tx, session, activity) => {
        if (activity.status === "completed") throw new ConversationConflict()
        await this.interrupt(
          tx,
          session,
          parsed.data,
          parsed.data === "interrupted" || parsed.data === "expired"
            ? "interrupted"
            : "failed",
          correlation
        )
        const [updated] = await tx
          .select()
          .from(voiceActivities)
          .where(eq(voiceActivities.id, activity.id))
        if (!updated) throw new ResourceNotFound()
        return activityData(updated)
      }
    )
  }
  private async finish(
    tx: Transaction,
    session: Session,
    status: "ended" | "failed" | "interrupted",
    failureCode: GenerationFailure | null,
    correlation?: RequestCorrelation
  ) {
    if (terminal(session.status)) return sessionData(session)
    await this.interrupt(
      tx,
      session,
      failureCode ?? "interrupted",
      status === "failed" ? "failed" : "interrupted",
      correlation
    )
    const [updated] = await tx
      .update(voiceSessions)
      .set({ status, failureCode })
      .where(eq(voiceSessions.id, session.id))
      .returning()
    const operationStatus = status === "ended" ? "completed" : status
    const [operation] = await tx
      .update(operations)
      .set({
        status: operationStatus,
        failureCode,
        completedAt: sql`clock_timestamp()`,
      })
      .where(eq(operations.id, session.id))
      .returning()
    if (!updated || !operation) throw new ResourceNotFound()
    await appendEvent(
      tx,
      session.conversationId,
      `operation.${operationStatus}`,
      { operation: admission(operation) },
      correlation
    )
    return this.changed(tx, updated, correlation)
  }
  async requestEnd(
    accountId: string,
    conversationId: string,
    sessionId: string,
    correlation?: RequestCorrelation
  ) {
    return this.scoped(
      accountId,
      conversationId,
      sessionId,
      async (tx, session) => {
        if (terminal(session.status)) return sessionData(session)
        const now = await clock(tx)
        if (
          session.expiresAt <= now ||
          (session.status === "starting" && session.joinExpiresAt <= now)
        )
          return this.finish(tx, session, "interrupted", "expired", correlation)
        // A session never claimed cannot own audio/provider resources; claim shares this lock.
        if (session.status === "starting" && !session.ownerToken)
          return this.finish(tx, session, "ended", null, correlation)
        if (session.status === "ending") return sessionData(session)
        const [updated] = await tx
          .update(voiceSessions)
          .set({ status: "ending" })
          .where(eq(voiceSessions.id, session.id))
          .returning()
        if (!updated) throw new ResourceNotFound()
        return this.changed(tx, updated, correlation)
      }
    )
  }
  /** Caller confirms all owned resources have actually settled before invoking. */
  async settle(
    accountId: string,
    conversationId: string,
    sessionId: string,
    token: string,
    result: {
      status: "ended" | "failed" | "interrupted"
      failureCode?: GenerationFailure
    },
    correlation?: RequestCorrelation
  ) {
    if (
      !result ||
      typeof result !== "object" ||
      Array.isArray(result) ||
      Object.keys(result).some(
        (key) => key !== "status" && key !== "failureCode"
      ) ||
      !["ended", "failed", "interrupted"].includes(result.status) ||
      (result.failureCode !== undefined &&
        !generationFailureSchema.safeParse(result.failureCode).success) ||
      (result.status === "ended" && result.failureCode !== undefined)
    )
      throw new InvalidInput()
    return this.scoped(
      accountId,
      conversationId,
      sessionId,
      async (tx, session) => {
        if (!isUuid(token) || session.ownerToken !== token.toLowerCase())
          throw new ConversationConflict()
        if (terminal(session.status)) {
          if (
            session.status !== result.status ||
            session.failureCode !== (result.failureCode ?? null)
          )
            throw new ConversationConflict()
          return sessionData(session)
        }
        // A lease-expired owner can only confirm honest interruption recovery.
        if (session.expiresAt <= (await clock(tx)))
          return this.finish(tx, session, "interrupted", "expired", correlation)
        return this.finish(
          tx,
          session,
          result.status,
          result.failureCode ?? null,
          correlation
        )
      }
    )
  }
  async recoverExpired(limit = 20, correlation?: RequestCorrelation) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new InvalidInput()
    const candidates = await this.db
      .select()
      .from(voiceSessions)
      .where(
        and(
          inArray(voiceSessions.status, ["starting", "active", "ending"]),
          or(
            lte(voiceSessions.expiresAt, sql`clock_timestamp()`),
            and(
              eq(voiceSessions.status, "starting"),
              lte(voiceSessions.joinExpiresAt, sql`clock_timestamp()`)
            )
          )
        )
      )
      .orderBy(asc(voiceSessions.expiresAt), asc(voiceSessions.id))
      .limit(limit)
    let recovered = 0
    for (const candidate of candidates) {
      await this.scoped(
        candidate.accountId,
        candidate.conversationId,
        candidate.id,
        async (tx, session) => {
          const now = await clock(tx)
          if (
            !terminal(session.status) &&
            (session.expiresAt <= now ||
              (session.status === "starting" && session.joinExpiresAt <= now))
          ) {
            await this.finish(
              tx,
              session,
              "interrupted",
              "expired",
              correlation
            )
            recovered++
          }
        }
      )
    }
    return recovered
  }
}
