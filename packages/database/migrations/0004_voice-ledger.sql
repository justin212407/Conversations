CREATE TYPE "public"."voice_activity_state" AS ENUM('receiving', 'processing', 'completed', 'failed', 'interrupted');--> statement-breakpoint
CREATE TYPE "public"."voice_session_state" AS ENUM('starting', 'active', 'ending', 'ended', 'failed', 'interrupted');--> statement-breakpoint
CREATE TABLE "voice_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"client_request_id" uuid NOT NULL,
	"receipt_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"ordinal" integer NOT NULL,
	"user_message_id" uuid NOT NULL,
	"assistant_message_id" uuid NOT NULL,
	"context_cutoff" integer NOT NULL,
	"status" "voice_activity_state" DEFAULT 'receiving' NOT NULL,
	"final_frame" integer,
	"response_hash" text,
	"user_hash" text,
	"acknowledged_frame" integer,
	"failure_code" "generation_failure",
	CONSTRAINT "voice_activities_identity" CHECK ("voice_activities"."ordinal" > 0 AND "voice_activities"."context_cutoff" >= 0 AND "voice_activities"."user_message_id" <> "voice_activities"."assistant_message_id"),
	CONSTRAINT "voice_activities_final_frame" CHECK (("voice_activities"."final_frame" IS NULL AND "voice_activities"."response_hash" IS NULL AND "voice_activities"."acknowledged_frame" IS NULL) OR ("voice_activities"."final_frame" IS NOT NULL AND "voice_activities"."final_frame" > 0 AND "voice_activities"."response_hash" IS NOT NULL AND ("voice_activities"."acknowledged_frame" IS NULL OR "voice_activities"."acknowledged_frame" = "voice_activities"."final_frame")))
);
--> statement-breakpoint
CREATE TABLE "voice_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operation_kind" "operation_kind" DEFAULT 'voice' NOT NULL,
	"account_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"status" "voice_session_state" DEFAULT 'starting' NOT NULL,
	"owner_token" uuid,
	"next_activity_ordinal" integer DEFAULT 0 NOT NULL,
	"join_expires_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"failure_code" "generation_failure",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "voice_sessions_kind" CHECK ("voice_sessions"."operation_kind" = 'voice'),
	CONSTRAINT "voice_sessions_ordinal_nonnegative" CHECK ("voice_sessions"."next_activity_ordinal" >= 0),
	CONSTRAINT "voice_sessions_deadlines" CHECK ("voice_sessions"."join_expires_at" > "voice_sessions"."created_at" AND "voice_sessions"."expires_at" > "voice_sessions"."join_expires_at"),
	CONSTRAINT "voice_sessions_active_owner" CHECK ("voice_sessions"."status" <> 'active' OR "voice_sessions"."owner_token" IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "voice_sessions_id_conversation_idx" ON "voice_sessions" USING btree ("id","conversation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "operations_identity_scope_idx" ON "operations" USING btree ("id","conversation_id","account_id","kind");--> statement-breakpoint
ALTER TABLE "voice_activities" ADD CONSTRAINT "voice_activities_session_id_conversation_id_voice_sessions_id_conversation_id_fk" FOREIGN KEY ("session_id","conversation_id") REFERENCES "public"."voice_sessions"("id","conversation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_activities" ADD CONSTRAINT "voice_activities_user_message_id_conversation_id_messages_id_conversation_id_fk" FOREIGN KEY ("user_message_id","conversation_id") REFERENCES "public"."messages"("id","conversation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_activities" ADD CONSTRAINT "voice_activities_assistant_message_id_conversation_id_messages_id_conversation_id_fk" FOREIGN KEY ("assistant_message_id","conversation_id") REFERENCES "public"."messages"("id","conversation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_sessions" ADD CONSTRAINT "voice_sessions_id_conversation_id_account_id_operation_kind_operations_id_conversation_id_account_id_kind_fk" FOREIGN KEY ("id","conversation_id","account_id","operation_kind") REFERENCES "public"."operations"("id","conversation_id","account_id","kind") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "voice_activities_session_request_idx" ON "voice_activities" USING btree ("session_id","client_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "voice_activities_session_ordinal_idx" ON "voice_activities" USING btree ("session_id","ordinal");--> statement-breakpoint
CREATE UNIQUE INDEX "voice_activities_user_message_idx" ON "voice_activities" USING btree ("user_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "voice_activities_assistant_message_idx" ON "voice_activities" USING btree ("assistant_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "voice_activities_receipt_idx" ON "voice_activities" USING btree ("receipt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "voice_activities_one_unfinished_idx" ON "voice_activities" USING btree ("session_id") WHERE "voice_activities"."status" in ('receiving', 'processing');--> statement-breakpoint

CREATE INDEX "voice_sessions_expiry_idx" ON "voice_sessions" USING btree ("expires_at");--> statement-breakpoint
