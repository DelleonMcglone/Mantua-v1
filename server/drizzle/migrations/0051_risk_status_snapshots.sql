-- Task 026 — a snapshot of `risk_status` each time it is recorded, so
-- that the change between two (a new drawdown level, a response turning
-- on or off) can be alerted. Insert-only (the Task 022 trigger function
-- refuses UPDATE and DELETE). Operator-only. Idempotent per the 0009 rule.
CREATE TABLE IF NOT EXISTS "risk_status_snapshots" (
  "id" serial PRIMARY KEY,
  "at" timestamp (3) with time zone NOT NULL,
  "account_type" varchar(8) NOT NULL,
  "policy_version" integer NOT NULL,
  "status" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "risk_status_snapshots_type" ON "risk_status_snapshots" ("account_type", "id");
--> statement-breakpoint
DROP TRIGGER IF EXISTS "risk_status_snapshots_no_change" ON "risk_status_snapshots";
--> statement-breakpoint
CREATE TRIGGER "risk_status_snapshots_no_change" BEFORE UPDATE OR DELETE ON "risk_status_snapshots" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
