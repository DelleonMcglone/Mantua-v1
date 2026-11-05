-- Task 100 (D-139, D-140): external venue quotes (Polymarket proof of
-- concept) as an internal, append-only evaluation ledger in their OWN table,
-- so no existing reader of market_observations can serve them as a closing
-- line. quarantined_at is the clean-stop mark (D-139 condition 6).
--
-- Idempotent (IF NOT EXISTS) per the 0009 convention.

CREATE TABLE IF NOT EXISTS "venue_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_event_id" varchar(64) NOT NULL,
	"league" varchar(16) NOT NULL,
	"kickoff_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"venue" varchar(32) NOT NULL,
	"venue_event_id" varchar(128) NOT NULL,
	"venue_market_id" varchar(128) NOT NULL,
	"quote_type" varchar(32) NOT NULL,
	"home_price_bps" integer NOT NULL,
	"away_price_bps" integer NOT NULL,
	"label" varchar(16) NOT NULL,
	"hours_to_kickoff" varchar(16) NOT NULL,
	"terms_effective_date" varchar(10) NOT NULL,
	"quarantined_at" timestamp with time zone,
	"provenance" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_observations_event_label_idx" ON "venue_observations" USING btree ("provider_event_id","venue","label");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_observations_observed_idx" ON "venue_observations" USING btree ("observed_at");
