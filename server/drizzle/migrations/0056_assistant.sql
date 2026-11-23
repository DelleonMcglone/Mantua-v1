-- Task 032: the analytics assistant. Conversations with their pinned
-- model and prompt version, and each turn with its answer, the tool calls
-- and result ids it rests on, its checks and the session focus. Insert-only.
CREATE TABLE IF NOT EXISTS "assistant_conversations" (
  "id" varchar(40) PRIMARY KEY,
  "created_at" timestamp (3) with time zone NOT NULL,
  "model" varchar(64) NOT NULL,
  "prompt_version" varchar(40) NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "assistant_turns" (
  "id" serial PRIMARY KEY,
  "conversation_id" varchar(40) NOT NULL REFERENCES "assistant_conversations" ("id"),
  "at" timestamp (3) with time zone NOT NULL,
  "message" text NOT NULL,
  "answer" text NOT NULL,
  "mode" varchar(12) NOT NULL,
  "sources" jsonb NOT NULL,
  "checks" jsonb NOT NULL,
  "focus" jsonb NOT NULL,
  "model" varchar(64) NOT NULL,
  "prompt_version" varchar(40) NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "assistant_turns_mode" CHECK ("mode" IN ('model', 'regenerated', 'table', 'refusal', 'error'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "assistant_turns_conversation" ON "assistant_turns" ("conversation_id", "id");
--> statement-breakpoint
DROP TRIGGER IF EXISTS "assistant_conversations_no_change" ON "assistant_conversations";
--> statement-breakpoint
CREATE TRIGGER "assistant_conversations_no_change" BEFORE UPDATE OR DELETE ON "assistant_conversations" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "assistant_turns_no_change" ON "assistant_turns";
--> statement-breakpoint
CREATE TRIGGER "assistant_turns_no_change" BEFORE UPDATE OR DELETE ON "assistant_turns" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
