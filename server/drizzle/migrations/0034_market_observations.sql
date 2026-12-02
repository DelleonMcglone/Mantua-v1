-- Task 081 (calibration brief, 2026-11-02): sportsbook odds as append-only
-- observations with their own timestamps and raw prices, so a forecast can
-- be benchmarked against what the market said at the SAME time.
--
-- Idempotent (IF NOT EXISTS) per the 0009 convention.

CREATE TABLE IF NOT EXISTS "market_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_event_id" varchar(64) NOT NULL,
	"league" varchar(16),
	"kickoff_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source" varchar(32) NOT NULL,
	"sportsbook" varchar(64),
	"odds_type" varchar(16) NOT NULL,
	"raw_home_odds" varchar(16),
	"raw_away_odds" varchar(16),
	"spread" numeric(5, 1),
	"home_implied_bps" integer NOT NULL,
	"no_vig_method" varchar(32) NOT NULL,
	"label" varchar(16) NOT NULL,
	"hours_to_kickoff" numeric(8, 2) NOT NULL,
	"provenance" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "market_observations_event_time_idx" ON "market_observations" USING btree ("provider_event_id","observed_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "market_observations_label_idx" ON "market_observations" USING btree ("provider_event_id","label");
