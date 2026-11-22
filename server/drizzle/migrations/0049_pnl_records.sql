-- Task 023 — a record of each P&L result as it was produced: the period,
-- the lot method and the mark method it was computed under, whether it
-- tied out and whether it was final. Insert-only (the Task 022 trigger
-- function refuses UPDATE and DELETE), so that when the lot method is
-- changed and history is recalculated, the earlier results stay, labeled
-- with their method. Operator-only. Idempotent per the 0009 rule.
CREATE TABLE IF NOT EXISTS "pnl_records" (
  "id" serial PRIMARY KEY,
  "produced_at" timestamp (3) with time zone NOT NULL,
  "account_type" varchar(8) NOT NULL,
  "account_id" varchar(64) NOT NULL,
  "period_kind" varchar(16) NOT NULL,
  "period_start" timestamp (3) with time zone NOT NULL,
  "period_end" timestamp (3) with time zone NOT NULL,
  "lot_method" varchar(8) NOT NULL,
  "mark_method" varchar(8) NOT NULL,
  "ties_out" boolean NOT NULL,
  "final" boolean NOT NULL,
  "result" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pnl_records_account" ON "pnl_records" ("account_id", "id");
--> statement-breakpoint
DROP TRIGGER IF EXISTS "pnl_records_no_change" ON "pnl_records";
--> statement-breakpoint
CREATE TRIGGER "pnl_records_no_change" BEFORE UPDATE OR DELETE ON "pnl_records" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
