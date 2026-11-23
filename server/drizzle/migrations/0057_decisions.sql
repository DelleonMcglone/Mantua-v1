-- Task 033: the connected flow. A decision (a game, and the contract and
-- side once chosen), every step taken on it as a timeline (what was viewed,
-- what Mantua said, what the user did), and a watchlist. All insert-only:
-- a decision's state is derived from its steps.
CREATE TABLE IF NOT EXISTS "decisions" (
  "id" varchar(40) PRIMARY KEY,
  "created_at" timestamp (3) with time zone NOT NULL,
  "game_id" varchar(32) NOT NULL,
  "contract_id" varchar(128),
  "side" varchar(4),
  "origin" varchar(16) NOT NULL,
  "conversation_id" varchar(40),
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "decisions_game" ON "decisions" ("game_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "decision_steps" (
  "id" serial PRIMARY KEY,
  "decision_id" varchar(40) NOT NULL REFERENCES "decisions" ("id"),
  "at" timestamp (3) with time zone NOT NULL,
  "kind" varchar(20) NOT NULL,
  "actor" varchar(8) NOT NULL,
  "source" varchar(40) NOT NULL,
  "ref" jsonb NOT NULL,
  "summary" text NOT NULL,
  "duration_ms" integer,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "decision_steps_actor" CHECK ("actor" IN ('user', 'mantua', 'chat'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "decision_steps_decision" ON "decision_steps" ("decision_id", "id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "watchlist_entries" (
  "id" serial PRIMARY KEY,
  "at" timestamp (3) with time zone NOT NULL,
  "action" varchar(8) NOT NULL,
  "game_id" varchar(32) NOT NULL,
  "contract_id" varchar(128),
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "watchlist_entries_action" CHECK ("action" IN ('add', 'remove'))
);
--> statement-breakpoint
DROP TRIGGER IF EXISTS "decisions_no_change" ON "decisions";
--> statement-breakpoint
CREATE TRIGGER "decisions_no_change" BEFORE UPDATE OR DELETE ON "decisions" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "decision_steps_no_change" ON "decision_steps";
--> statement-breakpoint
CREATE TRIGGER "decision_steps_no_change" BEFORE UPDATE OR DELETE ON "decision_steps" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "watchlist_entries_no_change" ON "watchlist_entries";
--> statement-breakpoint
CREATE TRIGGER "watchlist_entries_no_change" BEFORE UPDATE OR DELETE ON "watchlist_entries" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
