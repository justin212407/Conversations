import { sql } from "drizzle-orm"
import {
  check,
  index,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  jsonb,
  type AnyPgColumn,
} from "drizzle-orm/pg-core"

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkSubject: text("clerk_subject").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "accounts_subject_nonempty",
      sql`char_length(${table.clerkSubject}) between 1 and 255`
    ),
  ]
)

export const transportTickets = pgTable(
  "transport_tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketHash: varchar("ticket_hash", { length: 64 }).notNull().unique(),
    purpose: text("purpose").$type<"history" | "audio">().notNull(),
    accountId: uuid("account_id").notNull(),
    conversationId: uuid("conversation_id").notNull(),
    origin: text("origin").notNull(),
    voiceSessionId: uuid("voice_session_id"),
    ticketExpiresAt: timestamp("ticket_expires_at", {
      withTimezone: true,
    }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.conversationId, table.accountId],
      foreignColumns: [conversations.id, conversations.accountId],
    }),
    foreignKey({
      columns: [table.voiceSessionId, table.conversationId],
      foreignColumns: [voiceSessions.id, voiceSessions.conversationId],
    }),
    index("transport_tickets_expiry_idx").on(table.expiresAt),
    check(
      "transport_tickets_hash",
      sql`${table.ticketHash} ~ '^[a-f0-9]{64}$'`
    ),
    check(
      "transport_tickets_scope",
      sql`(${table.purpose} = 'history' AND ${table.voiceSessionId} IS NULL) OR (${table.purpose} = 'audio' AND ${table.voiceSessionId} IS NOT NULL)`
    ),
    check(
      "transport_tickets_deadlines",
      sql`${table.ticketExpiresAt} <= ${table.expiresAt} AND ${table.expiresAt} > ${table.createdAt}`
    ),
    check("transport_tickets_origin", sql`char_length(${table.origin}) > 0`),
  ]
)

export const conversationStatus = pgEnum("conversation_status", [
  "active",
  "archived",
  "deleted",
])
export const messageRole = pgEnum("message_role", ["user", "assistant"])
export const messageModality = pgEnum("message_modality", ["text", "voice"])
export const messageState = pgEnum("message_state", [
  "pending",
  "streaming",
  "completed",
  "failed",
  "interrupted",
])

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    title: varchar("title", { length: 120 }).notNull(),
    status: conversationStatus("status").notNull().default("active"),
    nextMessageSequence: integer("next_message_sequence").notNull().default(0),
    nextEventSequence: integer("next_event_sequence").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("conversations_id_account_idx").on(table.id, table.accountId),
    index("conversations_account_updated_idx").on(
      table.accountId,
      table.updatedAt.desc(),
      table.id.desc()
    ),
    index("conversations_account_status_idx").on(table.accountId, table.status),
    check(
      "conversations_title_nonempty",
      sql`char_length(trim(${table.title})) > 0`
    ),
    check(
      "conversations_sequence_nonnegative",
      sql`${table.nextMessageSequence} >= 0`
    ),
    check(
      "conversations_event_sequence_nonnegative",
      sql`${table.nextEventSequence} >= 0`
    ),
  ]
)

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "restrict" }),
    sequence: integer("sequence").notNull(),
    role: messageRole("role").notNull(),
    modality: messageModality("modality").notNull(),
    content: text("content").notNull(),
    state: messageState("state").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("messages_id_conversation_idx").on(
      table.id,
      table.conversationId
    ),
    uniqueIndex("messages_conversation_sequence_idx").on(
      table.conversationId,
      table.sequence
    ),
    check("messages_sequence_positive", sql`${table.sequence} > 0`),
  ]
)

export const operationState = pgEnum("operation_state", [
  "pending",
  "running",
  "completed",
  "failed",
  "interrupted",
])
export const operationKind = pgEnum("operation_kind", ["text", "voice"])
export const generationFailure = pgEnum("generation_failure", [
  "provider_unavailable",
  "provider_error",
  "timeout",
  "context_limit",
  "output_limit",
  "interrupted",
  "expired",
])
export const operations = pgTable(
  "operations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").notNull(),
    conversationId: uuid("conversation_id").notNull(),
    clientRequestId: uuid("client_request_id").notNull(),
    requestHash: text("request_hash").notNull(),
    kind: operationKind("kind").notNull(),
    status: operationState("status").notNull().default("pending"),
    inputMessageId: uuid("input_message_id"),
    assistantMessageId: uuid("assistant_message_id"),
    retryOf: uuid("retry_of").references((): AnyPgColumn => operations.id, {
      onDelete: "restrict",
    }),
    executionToken: uuid("execution_token"),
    failureCode: generationFailure("failure_code"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    resultHash: text("result_hash"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("operations_identity_scope_idx").on(
      table.id,
      table.conversationId,
      table.accountId,
      table.kind
    ),
    uniqueIndex("operations_assistant_message_idx")
      .on(table.assistantMessageId)
      .where(sql`${table.assistantMessageId} IS NOT NULL`),
    uniqueIndex("operations_account_request_idx").on(
      table.accountId,
      table.clientRequestId
    ),
    uniqueIndex("operations_one_active_idx")
      .on(table.conversationId)
      .where(sql`${table.status} in ('pending', 'running')`),
    foreignKey({
      columns: [table.conversationId, table.accountId],
      foreignColumns: [conversations.id, conversations.accountId],
    }),
    foreignKey({
      columns: [table.inputMessageId, table.conversationId],
      foreignColumns: [messages.id, messages.conversationId],
    }),
    foreignKey({
      columns: [table.assistantMessageId, table.conversationId],
      foreignColumns: [messages.id, messages.conversationId],
    }),
    check(
      "operations_text_messages",
      sql`${table.kind} <> 'text' OR (${table.inputMessageId} IS NOT NULL AND ${table.assistantMessageId} IS NOT NULL AND ${table.inputMessageId} <> ${table.assistantMessageId})`
    ),
  ]
)

export const handoffKind = pgEnum("handoff_kind", ["job", "event"])
export const handoffs = pgTable(
  "handoffs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "restrict" }),
    operationId: uuid("operation_id").references(() => operations.id, {
      onDelete: "restrict",
    }),
    kind: handoffKind("kind").notNull(),
    sequence: integer("sequence"),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    leaseToken: uuid("lease_token"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("handoffs_event_sequence_idx")
      .on(table.conversationId, table.sequence)
      .where(sql`${table.kind} = 'event'`),
    uniqueIndex("handoffs_operation_job_idx")
      .on(table.operationId)
      .where(sql`${table.kind} = 'job'`),
    index("handoffs_pending_idx")
      .on(table.kind, table.createdAt)
      .where(
        sql`${table.deliveredAt} IS NULL AND ${table.cancelledAt} IS NULL`
      ),
    check(
      "handoffs_kind_shape",
      sql`(${table.kind} = 'event' AND ${table.sequence} IS NOT NULL AND ${table.sequence} > 0) OR (${table.kind} = 'job' AND ${table.sequence} IS NULL AND ${table.operationId} IS NOT NULL)`
    ),
    check(
      "handoffs_lease_shape",
      sql`(${table.leaseToken} IS NULL) = (${table.leaseExpiresAt} IS NULL)`
    ),
  ]
)

export const finalizedDeliveries = pgTable(
  "finalized_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull(),
    deliveryId: uuid("delivery_id").notNull(),
    payloadHash: text("payload_hash").notNull(),
    messageId: uuid("message_id").notNull(),
  },
  (table) => [
    uniqueIndex("finalized_deliveries_identity_idx").on(
      table.conversationId,
      table.deliveryId
    ),
    foreignKey({
      columns: [table.messageId, table.conversationId],
      foreignColumns: [messages.id, messages.conversationId],
    }),
  ]
)

export const voiceSessionState = pgEnum("voice_session_state", [
  "starting",
  "active",
  "ending",
  "ended",
  "failed",
  "interrupted",
])
export const voiceActivityState = pgEnum("voice_activity_state", [
  "receiving",
  "processing",
  "completed",
  "failed",
  "interrupted",
])
export const voiceSessions = pgTable(
  "voice_sessions",
  {
    id: uuid("id").primaryKey(),
    kind: operationKind("operation_kind").notNull().default("voice"),
    accountId: uuid("account_id").notNull(),
    conversationId: uuid("conversation_id").notNull(),
    status: voiceSessionState("status").notNull().default("starting"),
    ownerToken: uuid("owner_token"),
    nextActivityOrdinal: integer("next_activity_ordinal").notNull().default(0),
    joinExpiresAt: timestamp("join_expires_at", {
      withTimezone: true,
    }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    failureCode: generationFailure("failure_code"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("voice_sessions_id_conversation_idx").on(
      table.id,
      table.conversationId
    ),
    foreignKey({
      columns: [table.id, table.conversationId, table.accountId, table.kind],
      foreignColumns: [
        operations.id,
        operations.conversationId,
        operations.accountId,
        operations.kind,
      ],
    }),
    check("voice_sessions_kind", sql`${table.kind} = 'voice'`),
    check(
      "voice_sessions_ordinal_nonnegative",
      sql`${table.nextActivityOrdinal} >= 0`
    ),
    check(
      "voice_sessions_deadlines",
      sql`${table.joinExpiresAt} > ${table.createdAt} AND ${table.expiresAt} > ${table.joinExpiresAt}`
    ),
    check(
      "voice_sessions_active_owner",
      sql`${table.status} <> 'active' OR ${table.ownerToken} IS NOT NULL`
    ),
    index("voice_sessions_expiry_idx").on(table.expiresAt),
  ]
)
export const voiceActivities = pgTable(
  "voice_activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id").notNull(),
    conversationId: uuid("conversation_id").notNull(),
    clientRequestId: uuid("client_request_id").notNull(),
    receiptId: uuid("receipt_id").notNull().defaultRandom(),
    ordinal: integer("ordinal").notNull(),
    userMessageId: uuid("user_message_id").notNull(),
    assistantMessageId: uuid("assistant_message_id").notNull(),
    contextCutoff: integer("context_cutoff").notNull(),
    status: voiceActivityState("status").notNull().default("receiving"),
    finalFrame: integer("final_frame"),
    responseHash: text("response_hash"),
    userHash: text("user_hash"),
    acknowledgedFrame: integer("acknowledged_frame"),
    failureCode: generationFailure("failure_code"),
  },
  (table) => [
    foreignKey({
      columns: [table.sessionId, table.conversationId],
      foreignColumns: [voiceSessions.id, voiceSessions.conversationId],
    }),
    foreignKey({
      columns: [table.userMessageId, table.conversationId],
      foreignColumns: [messages.id, messages.conversationId],
    }),
    foreignKey({
      columns: [table.assistantMessageId, table.conversationId],
      foreignColumns: [messages.id, messages.conversationId],
    }),
    uniqueIndex("voice_activities_session_request_idx").on(
      table.sessionId,
      table.clientRequestId
    ),
    uniqueIndex("voice_activities_session_ordinal_idx").on(
      table.sessionId,
      table.ordinal
    ),
    uniqueIndex("voice_activities_user_message_idx").on(table.userMessageId),
    uniqueIndex("voice_activities_assistant_message_idx").on(
      table.assistantMessageId
    ),
    uniqueIndex("voice_activities_receipt_idx").on(table.receiptId),
    uniqueIndex("voice_activities_one_unfinished_idx")
      .on(table.sessionId)
      .where(sql`${table.status} in ('receiving', 'processing')`),
    check(
      "voice_activities_identity",
      sql`${table.ordinal} > 0 AND ${table.contextCutoff} >= 0 AND ${table.userMessageId} <> ${table.assistantMessageId}`
    ),
    check(
      "voice_activities_final_frame",
      sql`(${table.finalFrame} IS NULL AND ${table.responseHash} IS NULL AND ${table.acknowledgedFrame} IS NULL) OR (${table.finalFrame} IS NOT NULL AND ${table.finalFrame} > 0 AND ${table.responseHash} IS NOT NULL AND (${table.acknowledgedFrame} IS NULL OR ${table.acknowledgedFrame} = ${table.finalFrame}))`
    ),
  ]
)
