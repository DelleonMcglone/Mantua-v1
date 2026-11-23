-- Task 027 — the paper engine's own records: paper accounts (mode,
-- strategy, starting capital, and the account a reset replaced), paper
-- orders with their pre-trade checks, every order state change, when an
-- order began resting, the owner's cancel requests, every simulated fill
-- with the depth or trade it took and its predicted-vs-simulated costs,
-- and each engine run. Money and positions go to the Task 022 ledger.
-- All insert-only (the Task 022 trigger function refuses UPDATE and
-- DELETE). No foreign key points into the Task 022 tables, which stay
-- independent of these: a paper account's ledger account is created with
-- it, in the same call. Operator-only. Idempotent per the 0009 rule.
CREATE TABLE IF NOT EXISTS "paper_sim_accounts" (
  "account_id" varchar(64) PRIMARY KEY,
  "mode" varchar(12) NOT NULL,
  "strategy" varchar(120) NOT NULL,
  "starting_capital" numeric(20, 6) NOT NULL,
  "created_at" timestamp (3) with time zone NOT NULL,
  "replaces" varchar(64) REFERENCES "paper_sim_accounts" ("account_id"),
  "note" text,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "paper_sim_accounts_mode" CHECK ("mode" IN ('live_paper', 'replay'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "paper_sim_accounts_one_replacement" ON "paper_sim_accounts" ("replaces") WHERE "replaces" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paper_sim_orders" (
  "id" serial PRIMARY KEY,
  "account_id" varchar(64) NOT NULL REFERENCES "paper_sim_accounts" ("account_id"),
  "mode" varchar(12) NOT NULL,
  "venue" varchar(32) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "side" varchar(4) NOT NULL,
  "kind" varchar(8) NOT NULL,
  "quantity" numeric(20, 6) NOT NULL,
  "limit_price" numeric(10, 6),
  "tif" varchar(4) NOT NULL,
  "expires_at" timestamp (3) with time zone,
  "placed_at" timestamp (3) with time zone NOT NULL,
  "settings_version" integer NOT NULL,
  "links" jsonb,
  "checks" jsonb NOT NULL,
  "predicted_costs" jsonb,
  "decision_mid" numeric(10, 6),
  "liquidity_label" varchar(16),
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "paper_sim_orders_side" CHECK ("side" IN ('buy', 'sell')),
  CONSTRAINT "paper_sim_orders_kind" CHECK ("kind" IN ('market', 'limit')),
  CONSTRAINT "paper_sim_orders_tif" CHECK ("tif" IN ('IOC', 'FOK', 'GTC', 'GTD'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "paper_sim_orders_account" ON "paper_sim_orders" ("account_id", "placed_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paper_sim_order_events" (
  "id" serial PRIMARY KEY,
  "order_id" integer NOT NULL REFERENCES "paper_sim_orders" ("id"),
  "at" timestamp (3) with time zone NOT NULL,
  "state" varchar(20) NOT NULL,
  "reason" text NOT NULL,
  "filled" numeric(20, 6) NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "paper_sim_order_events_order" ON "paper_sim_order_events" ("order_id", "id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paper_sim_order_rests" (
  "order_id" integer PRIMARY KEY REFERENCES "paper_sim_orders" ("id"),
  "at" timestamp (3) with time zone NOT NULL,
  "queue_ahead" numeric(20, 6) NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paper_sim_cancel_requests" (
  "id" serial PRIMARY KEY,
  "order_id" integer NOT NULL REFERENCES "paper_sim_orders" ("id"),
  "at" timestamp (3) with time zone NOT NULL,
  "reason" text NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paper_sim_fills" (
  "id" serial PRIMARY KEY,
  "order_id" integer NOT NULL REFERENCES "paper_sim_orders" ("id"),
  "seq" integer NOT NULL,
  "account_id" varchar(64) NOT NULL,
  "mode" varchar(12) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "side" varchar(4) NOT NULL,
  "at" timestamp (3) with time zone NOT NULL,
  "price" numeric(10, 6) NOT NULL,
  "quantity" numeric(20, 6) NOT NULL,
  "liquidity" varchar(5) NOT NULL,
  "rule" varchar(16) NOT NULL,
  "fee" numeric(20, 6) NOT NULL,
  "fee_version" integer,
  "book_received_at" timestamp (3) with time zone,
  "trade_id" bigint,
  "took_side" varchar(3),
  "took_price" numeric(10, 6),
  "cost_check" jsonb,
  "settings_version" integer NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "paper_sim_fills_order_seq" UNIQUE ("order_id", "seq")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "paper_sim_fills_contract" ON "paper_sim_fills" ("mode", "contract_id", "at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paper_sim_runs" (
  "id" serial PRIMARY KEY,
  "mode" varchar(12) NOT NULL,
  "from_at" timestamp (3) with time zone NOT NULL,
  "to_at" timestamp (3) with time zone NOT NULL,
  "summary" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP TRIGGER IF EXISTS "paper_sim_accounts_no_change" ON "paper_sim_accounts";
--> statement-breakpoint
CREATE TRIGGER "paper_sim_accounts_no_change" BEFORE UPDATE OR DELETE ON "paper_sim_accounts" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "paper_sim_orders_no_change" ON "paper_sim_orders";
--> statement-breakpoint
CREATE TRIGGER "paper_sim_orders_no_change" BEFORE UPDATE OR DELETE ON "paper_sim_orders" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "paper_sim_order_events_no_change" ON "paper_sim_order_events";
--> statement-breakpoint
CREATE TRIGGER "paper_sim_order_events_no_change" BEFORE UPDATE OR DELETE ON "paper_sim_order_events" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "paper_sim_order_rests_no_change" ON "paper_sim_order_rests";
--> statement-breakpoint
CREATE TRIGGER "paper_sim_order_rests_no_change" BEFORE UPDATE OR DELETE ON "paper_sim_order_rests" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "paper_sim_cancel_requests_no_change" ON "paper_sim_cancel_requests";
--> statement-breakpoint
CREATE TRIGGER "paper_sim_cancel_requests_no_change" BEFORE UPDATE OR DELETE ON "paper_sim_cancel_requests" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "paper_sim_fills_no_change" ON "paper_sim_fills";
--> statement-breakpoint
CREATE TRIGGER "paper_sim_fills_no_change" BEFORE UPDATE OR DELETE ON "paper_sim_fills" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "paper_sim_runs_no_change" ON "paper_sim_runs";
--> statement-breakpoint
CREATE TRIGGER "paper_sim_runs_no_change" BEFORE UPDATE OR DELETE ON "paper_sim_runs" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
