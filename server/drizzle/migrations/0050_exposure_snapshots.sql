-- Task 024 — exposure snapshots: the daily exposure report and the
-- pre-kickoff snapshot of each NFL week, with the alerts raised then.
-- Insert-only (the Task 022 trigger function refuses UPDATE and DELETE).
-- Operator-only. Idempotent per the 0009 rule.
CREATE TABLE IF NOT EXISTS "exposure_snapshots" (
  "id" serial PRIMARY KEY,
  "at" timestamp (3) with time zone NOT NULL,
  "account_type" varchar(8) NOT NULL,
  "kind" varchar(16) NOT NULL,
  "week" varchar(32),
  "correlation_model" varchar(16) NOT NULL,
  "summary" jsonb NOT NULL,
  "alerts" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exposure_snapshots_type" ON "exposure_snapshots" ("account_type", "id");
--> statement-breakpoint
DROP TRIGGER IF EXISTS "exposure_snapshots_no_change" ON "exposure_snapshots";
--> statement-breakpoint
CREATE TRIGGER "exposure_snapshots_no_change" BEFORE UPDATE OR DELETE ON "exposure_snapshots" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
