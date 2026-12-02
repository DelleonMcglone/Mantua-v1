-- Task 022 — the portfolio ledger. `ledger_events` is the single source
-- of truth for balances and positions: append-only (a trigger refuses any
-- UPDATE or DELETE), with a correction made as a new event that reverses
-- the original. A venue record id is stored encrypted, with a keyed hash
-- beside it so that reading venue history twice adds nothing. Rates,
-- reconciliation runs and issues and the audit log of account reads are
-- insert-only too. Operator-only. Idempotent per the 0009 rule.
CREATE TABLE IF NOT EXISTS "portfolio_accounts" (
  "id" varchar(64) PRIMARY KEY,
  "type" varchar(8) NOT NULL,
  "venue" varchar(32) NOT NULL,
  "currency" varchar(16) NOT NULL,
  "label" varchar(64) NOT NULL,
  "identifier_enc" text,
  "identifier_hint" varchar(8),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "portfolio_accounts_type" CHECK ("type" IN ('paper', 'live'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ledger_events" (
  "id" serial PRIMARY KEY,
  "account_id" varchar(64) NOT NULL REFERENCES "portfolio_accounts" ("id"),
  "venue" varchar(32) NOT NULL,
  "type" varchar(16) NOT NULL,
  "contract_id" varchar(128),
  "side" varchar(4),
  "quantity" numeric(24, 6),
  "price" numeric(12, 6),
  "amount" numeric(24, 6) NOT NULL,
  "currency" varchar(16) NOT NULL,
  "venue_time" timestamp (3) with time zone NOT NULL,
  "recorded_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
  "source" varchar(8) NOT NULL,
  "venue_record_enc" text,
  "venue_record_key" varchar(64),
  "reverses" integer REFERENCES "ledger_events" ("id"),
  "estimated" boolean DEFAULT false NOT NULL,
  "note" text,
  "links" jsonb,
  CONSTRAINT "ledger_events_source" CHECK ("source" IN ('venue', 'paper', 'manual')),
  CONSTRAINT "ledger_events_adjustment" CHECK ("type" <> 'adjustment' OR ("source" = 'manual' AND "note" IS NOT NULL)),
  CONSTRAINT "ledger_events_reversal_note" CHECK ("reverses" IS NULL OR "note" IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ledger_events_record" ON "ledger_events" ("account_id", "venue_record_key") WHERE "venue_record_key" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ledger_events_one_reversal" ON "ledger_events" ("reverses") WHERE "reverses" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ledger_events_account" ON "ledger_events" ("account_id", "venue_time", "id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "portfolio_fx_rates" (
  "id" serial PRIMARY KEY,
  "currency" varchar(16) NOT NULL,
  "usd" numeric(18, 8) NOT NULL,
  "source" text NOT NULL,
  "at" timestamp (3) with time zone NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "reconciliation_runs" (
  "id" serial PRIMARY KEY,
  "account_id" varchar(64) NOT NULL,
  "at" timestamp (3) with time zone NOT NULL,
  "status" varchar(24) NOT NULL,
  "derived" jsonb NOT NULL,
  "reported" jsonb,
  "issues" integer NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "reconciliation_issues" (
  "id" serial PRIMARY KEY,
  "run_id" integer NOT NULL,
  "account_id" varchar(64) NOT NULL,
  "kind" varchar(16) NOT NULL,
  "contract_id" varchar(128),
  "derived" numeric(24, 6) NOT NULL,
  "reported" numeric(24, 6) NOT NULL,
  "difference" numeric(24, 6) NOT NULL,
  "likely_cause" text NOT NULL,
  "event_ids" jsonb NOT NULL,
  "at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "portfolio_audit_log" (
  "id" serial PRIMARY KEY,
  "at" timestamp (3) with time zone DEFAULT now() NOT NULL,
  "actor" varchar(64) NOT NULL,
  "account_type" varchar(8) NOT NULL,
  "account_id" varchar(64),
  "action" varchar(48) NOT NULL,
  "detail" jsonb NOT NULL
);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION portfolio_ledger_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'the portfolio ledger is append-only: a recorded row is never edited or deleted';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "ledger_events_no_change" ON "ledger_events";
--> statement-breakpoint
CREATE TRIGGER "ledger_events_no_change" BEFORE UPDATE OR DELETE ON "ledger_events" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "portfolio_fx_rates_no_change" ON "portfolio_fx_rates";
--> statement-breakpoint
CREATE TRIGGER "portfolio_fx_rates_no_change" BEFORE UPDATE OR DELETE ON "portfolio_fx_rates" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "reconciliation_runs_no_change" ON "reconciliation_runs";
--> statement-breakpoint
CREATE TRIGGER "reconciliation_runs_no_change" BEFORE UPDATE OR DELETE ON "reconciliation_runs" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "reconciliation_issues_no_change" ON "reconciliation_issues";
--> statement-breakpoint
CREATE TRIGGER "reconciliation_issues_no_change" BEFORE UPDATE OR DELETE ON "reconciliation_issues" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "portfolio_audit_log_no_change" ON "portfolio_audit_log";
--> statement-breakpoint
CREATE TRIGGER "portfolio_audit_log_no_change" BEFORE UPDATE OR DELETE ON "portfolio_audit_log" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
