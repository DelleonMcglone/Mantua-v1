-- Task 028 — trade previews and the decisions on them. Each preview is a
-- frozen snapshot (its sections, the source snapshot every number was
-- read from, the book snapshot, spec, rules, fee, risk policy and
-- settings versions) with an expiry. Each decision on one (confirmed,
-- edited, refreshed, abandoned, blocked) is its own row, with the size
-- chosen and any acknowledgement. Both insert-only (the Task 022 trigger
-- function refuses UPDATE and DELETE). A paper order carries the preview
-- it was confirmed from, and a preview backs at most one order.
-- Operator-only. Idempotent per the 0009 rule.
CREATE TABLE IF NOT EXISTS "trade_previews" (
  "id" varchar(40) PRIMARY KEY,
  "created_at" timestamp (3) with time zone NOT NULL,
  "expires_at" timestamp (3) with time zone NOT NULL,
  "settings_version" integer NOT NULL,
  "account_id" varchar(64) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "side" varchar(4) NOT NULL,
  "kind" varchar(8) NOT NULL,
  "quantity" numeric(20, 6) NOT NULL,
  "limit_price" numeric(10, 6),
  "call" varchar(16) NOT NULL,
  "worst_price" numeric(10, 6),
  "spec_version" integer,
  "book_snapshot_id" bigint,
  "preview" jsonb NOT NULL,
  "sources" jsonb NOT NULL,
  "refreshed_from" varchar(40),
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trade_previews_account" ON "trade_previews" ("account_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "trade_preview_decisions" (
  "id" serial PRIMARY KEY,
  "preview_id" varchar(40) NOT NULL REFERENCES "trade_previews" ("id"),
  "at" timestamp (3) with time zone NOT NULL,
  "decision" varchar(12) NOT NULL,
  "size" numeric(20, 6) NOT NULL,
  "limit_price" numeric(10, 6),
  "acknowledgements" jsonb NOT NULL,
  "reason" text NOT NULL,
  "next_preview_id" varchar(40),
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "trade_preview_decisions_kind" CHECK ("decision" IN ('confirmed', 'edited', 'refreshed', 'abandoned', 'blocked'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trade_preview_decisions_preview" ON "trade_preview_decisions" ("preview_id", "id");
--> statement-breakpoint
ALTER TABLE "paper_sim_orders" ADD COLUMN IF NOT EXISTS "preview_id" varchar(40);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "paper_sim_orders_one_per_preview" ON "paper_sim_orders" ("preview_id") WHERE "preview_id" IS NOT NULL;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trade_previews_no_change" ON "trade_previews";
--> statement-breakpoint
CREATE TRIGGER "trade_previews_no_change" BEFORE UPDATE OR DELETE ON "trade_previews" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trade_preview_decisions_no_change" ON "trade_preview_decisions";
--> statement-breakpoint
CREATE TRIGGER "trade_preview_decisions_no_change" BEFORE UPDATE OR DELETE ON "trade_preview_decisions" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
