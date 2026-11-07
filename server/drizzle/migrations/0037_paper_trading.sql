-- Task 109 (D-145): paper trading — a persistent simulated portfolio per
-- user in its OWN tables, so simulated fills never sit beside real ones in
-- market_fills, portfolio_transactions, the activity trade kinds, the agent
-- ledger or the forecast ledger. Mutable (positions update on each fill and
-- at settlement), so no append-only trigger.
--
-- Idempotent (IF NOT EXISTS) per the 0009 convention.

CREATE TABLE IF NOT EXISTS "paper_portfolios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"status" varchar(8) DEFAULT 'active' NOT NULL,
	"starting_usdc" numeric(20, 6) NOT NULL,
	"cash_usdc" numeric(20, 6) NOT NULL,
	"snapshot_source" varchar(8) NOT NULL,
	"snapshot_wallet_usdc" numeric(20, 6),
	"snapshot_wallet_address" varchar(42),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reset_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paper_positions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"portfolio_id" uuid NOT NULL,
	"provider_event_id" varchar(64) NOT NULL,
	"league" varchar(16),
	"outcome_index" smallint NOT NULL,
	"outcome_label" varchar(120) NOT NULL,
	"event_starts_at" timestamp with time zone NOT NULL,
	"market_id" varchar(66),
	"contracts" numeric(20, 6) DEFAULT '0' NOT NULL,
	"cost_usdc" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(8) DEFAULT 'open' NOT NULL,
	"realized_pnl_usdc" numeric(20, 6) DEFAULT '0' NOT NULL,
	"won" boolean,
	"settlement_usdc" numeric(20, 6),
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paper_fills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"portfolio_id" uuid NOT NULL,
	"position_id" uuid NOT NULL,
	"direction" varchar(4) NOT NULL,
	"usdc" numeric(20, 6) NOT NULL,
	"contracts" numeric(20, 6) NOT NULL,
	"fill_price_bps" integer NOT NULL,
	"reference_price_bps" integer NOT NULL,
	"fee_usdc" numeric(20, 6) NOT NULL,
	"fill_source" varchar(10) NOT NULL,
	"depth_usdc" numeric(20, 6),
	"price_impact_bps" integer,
	"actor" varchar(8) DEFAULT 'user' NOT NULL,
	"session_id" varchar(64),
	"agent_probability_bps" integer,
	"thesis" text,
	"quoted_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "paper_portfolios" ADD CONSTRAINT "paper_portfolios_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "paper_positions" ADD CONSTRAINT "paper_positions_portfolio_id_paper_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."paper_portfolios"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "paper_fills" ADD CONSTRAINT "paper_fills_portfolio_id_paper_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."paper_portfolios"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "paper_fills" ADD CONSTRAINT "paper_fills_position_id_paper_positions_id_fk" FOREIGN KEY ("position_id") REFERENCES "public"."paper_positions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "paper_portfolios_user_idx" ON "paper_portfolios" USING btree ("user_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "paper_portfolios_user_active_uq" ON "paper_portfolios" USING btree ("user_id") WHERE "paper_portfolios"."status" = 'active';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "paper_positions_portfolio_side_uq" ON "paper_positions" USING btree ("portfolio_id","provider_event_id","outcome_index");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "paper_positions_status_idx" ON "paper_positions" USING btree ("status","event_starts_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "paper_fills_portfolio_time_idx" ON "paper_fills" USING btree ("portfolio_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "paper_fills_position_idx" ON "paper_fills" USING btree ("position_id");
