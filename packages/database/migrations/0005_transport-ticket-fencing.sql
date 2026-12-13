CREATE TABLE "transport_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_hash" varchar(64) NOT NULL,
	"purpose" text NOT NULL,
	"account_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"origin" text NOT NULL,
	"voice_session_id" uuid,
	"ticket_expires_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transport_tickets_ticket_hash_unique" UNIQUE("ticket_hash"),
	CONSTRAINT "transport_tickets_hash" CHECK ("transport_tickets"."ticket_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "transport_tickets_scope" CHECK (("transport_tickets"."purpose" = 'history' AND "transport_tickets"."voice_session_id" IS NULL) OR ("transport_tickets"."purpose" = 'audio' AND "transport_tickets"."voice_session_id" IS NOT NULL)),
	CONSTRAINT "transport_tickets_deadlines" CHECK ("transport_tickets"."ticket_expires_at" <= "transport_tickets"."expires_at" AND "transport_tickets"."expires_at" > "transport_tickets"."created_at"),
	CONSTRAINT "transport_tickets_origin" CHECK (char_length("transport_tickets"."origin") > 0)
);
--> statement-breakpoint
ALTER TABLE "transport_tickets" ADD CONSTRAINT "transport_tickets_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_tickets" ADD CONSTRAINT "transport_tickets_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_tickets" ADD CONSTRAINT "transport_tickets_voice_session_id_conversation_id_voice_sessions_id_conversation_id_fk" FOREIGN KEY ("voice_session_id","conversation_id") REFERENCES "public"."voice_sessions"("id","conversation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transport_tickets_expiry_idx" ON "transport_tickets" USING btree ("expires_at");