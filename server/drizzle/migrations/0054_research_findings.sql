-- Task 030: research agents. Runs, the records they read (metadata, a
-- short excerpt and a content hash; never the text), findings with their
-- versions, conflicts, summaries and the rule actions. All insert-only.
CREATE TABLE IF NOT EXISTS "research_runs" (
  "id" varchar(40) PRIMARY KEY,
  "started_at" timestamp (3) with time zone NOT NULL,
  "finished_at" timestamp (3) with time zone NOT NULL,
  "as_of" timestamp (3) with time zone NOT NULL,
  "scope" jsonb NOT NULL,
  "model" varchar(64) NOT NULL,
  "prompt_version" varchar(40) NOT NULL,
  "summary_prompt_version" varchar(40) NOT NULL,
  "sources_version" integer NOT NULL,
  "rules_version" integer NOT NULL,
  "budget" jsonb NOT NULL,
  "usage" jsonb NOT NULL,
  "status" varchar(20) NOT NULL,
  "detail" text NOT NULL,
  "proposals" integer NOT NULL,
  "accepted" integer NOT NULL,
  "rejected" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "research_runs_status" CHECK ("status" IN ('ok', 'budget_exceeded', 'invalid_output', 'refused', 'error'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "research_records" (
  "id" serial PRIMARY KEY,
  "record_id" varchar(200) NOT NULL,
  "revision" varchar(200) NOT NULL,
  "run_id" varchar(40) NOT NULL,
  "source_id" varchar(40) NOT NULL,
  "feed" varchar(40) NOT NULL,
  "url" text,
  "outlet" varchar(80) NOT NULL,
  "tier" varchar(16) NOT NULL,
  "published_at" timestamp (3) with time zone NOT NULL,
  "retrieved_at" timestamp (3) with time zone NOT NULL,
  "status" varchar(40),
  "excerpt" varchar(300) NOT NULL,
  "content_hash" varchar(64) NOT NULL,
  "paywalled" boolean NOT NULL,
  "suspicious" boolean NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "research_records_revision" ON "research_records" ("record_id", "revision");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "research_findings" (
  "id" serial PRIMARY KEY,
  "key" varchar(20) NOT NULL,
  "version" integer NOT NULL,
  "run_id" varchar(40) NOT NULL,
  "status" varchar(12) NOT NULL,
  "claim" text NOT NULL,
  "type" varchar(16) NOT NULL,
  "entities" jsonb NOT NULL,
  "published_at" timestamp (3) with time zone NOT NULL,
  "retrieved_at" timestamp (3) with time zone NOT NULL,
  "sources" jsonb NOT NULL,
  "status_class" varchar(20),
  "importance" varchar(8) NOT NULL,
  "in_mantua" jsonb NOT NULL,
  "priced" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "research_findings_status" CHECK ("status" IN ('active', 'retracted')),
  CONSTRAINT "research_findings_type" CHECK ("type" IN ('injury_status', 'lineup', 'coaching', 'suspension', 'travel', 'other'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "research_findings_version" ON "research_findings" ("key", "version");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "research_findings_entities" ON "research_findings" USING gin ("entities");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "research_conflicts" (
  "id" serial PRIMARY KEY,
  "run_id" varchar(40) NOT NULL,
  "key_a" varchar(20) NOT NULL,
  "version_a" integer NOT NULL,
  "key_b" varchar(20) NOT NULL,
  "version_b" integer NOT NULL,
  "player_id" varchar(20) NOT NULL,
  "game_id" varchar(32) NOT NULL,
  "status" varchar(12) NOT NULL,
  "preferred" varchar(20),
  "why" text NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "research_conflicts_game" ON "research_conflicts" ("game_id", "id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "research_summaries" (
  "id" serial PRIMARY KEY,
  "run_id" varchar(40) NOT NULL,
  "kind" varchar(8) NOT NULL,
  "game_ids" jsonb NOT NULL,
  "writer" varchar(10) NOT NULL,
  "model" varchar(64),
  "prompt_version" varchar(40) NOT NULL,
  "sentences" jsonb NOT NULL,
  "rejected" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "research_actions" (
  "id" serial PRIMARY KEY,
  "run_id" varchar(40) NOT NULL,
  "rule" varchar(4) NOT NULL,
  "kind" varchar(16) NOT NULL,
  "finding_key" varchar(20) NOT NULL,
  "game_id" varchar(32) NOT NULL,
  "contract_id" varchar(128),
  "side" varchar(4),
  "detail" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "research_actions_game" ON "research_actions" ("game_id", "id");
--> statement-breakpoint
DROP TRIGGER IF EXISTS "research_runs_no_change" ON "research_runs";
--> statement-breakpoint
CREATE TRIGGER "research_runs_no_change" BEFORE UPDATE OR DELETE ON "research_runs" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "research_records_no_change" ON "research_records";
--> statement-breakpoint
CREATE TRIGGER "research_records_no_change" BEFORE UPDATE OR DELETE ON "research_records" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "research_findings_no_change" ON "research_findings";
--> statement-breakpoint
CREATE TRIGGER "research_findings_no_change" BEFORE UPDATE OR DELETE ON "research_findings" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "research_conflicts_no_change" ON "research_conflicts";
--> statement-breakpoint
CREATE TRIGGER "research_conflicts_no_change" BEFORE UPDATE OR DELETE ON "research_conflicts" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "research_summaries_no_change" ON "research_summaries";
--> statement-breakpoint
CREATE TRIGGER "research_summaries_no_change" BEFORE UPDATE OR DELETE ON "research_summaries" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "research_actions_no_change" ON "research_actions";
--> statement-breakpoint
CREATE TRIGGER "research_actions_no_change" BEFORE UPDATE OR DELETE ON "research_actions" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
