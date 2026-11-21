-- Task 012 (D-164) — live prediction-market data, Polymarket (international)
-- only, operator-only (D-139 condition 2). Contracts, status history,
-- mappings (the review queue is status = 'review'), venue statistics, book
-- snapshots, top-of-book changes, trades, and the feed's heartbeats and
-- incidents. Venue rows carry the Terms' effective date and quarantined_at
-- (D-139 conditions 5, 6). Append-only except contracts and mappings,
-- which hold the current state. Idempotent (IF NOT EXISTS) per the 0009 rule.
CREATE TABLE IF NOT EXISTS "venue_contracts" (
  "venue" varchar(32) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "event_id" varchar(128) NOT NULL,
  "market_id" varchar(128) NOT NULL,
  "title" text NOT NULL,
  "market_kind" varchar(16) NOT NULL,
  "outcome_label" varchar(64) NOT NULL,
  "line" numeric(8, 2),
  "raw_wording" text NOT NULL,
  "starts_at" timestamp with time zone,
  "home_name" varchar(64) NOT NULL,
  "home_alias" varchar(64) NOT NULL,
  "away_name" varchar(64) NOT NULL,
  "away_alias" varchar(64) NOT NULL,
  "tick_size" numeric(10, 6),
  "min_order_size" numeric(18, 4),
  "first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "terms_effective_date" varchar(10) NOT NULL,
  "quarantined_at" timestamp with time zone,
  PRIMARY KEY ("venue", "contract_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_contracts_event" ON "venue_contracts" ("venue", "event_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "venue_contract_status" (
  "id" serial PRIMARY KEY,
  "venue" varchar(32) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "status" varchar(16) NOT NULL,
  "result" varchar(8),
  "observed_at" timestamp with time zone NOT NULL,
  "terms_effective_date" varchar(10) NOT NULL,
  "quarantined_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_contract_status_at" ON "venue_contract_status" ("venue", "contract_id", "observed_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "venue_contract_mappings" (
  "venue" varchar(32) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "status" varchar(8) NOT NULL,
  "canonical_game_id" varchar(32),
  "outcome" jsonb,
  "flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "template_id" varchar(16) NOT NULL,
  "template" text NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("venue", "contract_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_contract_mappings_game" ON "venue_contract_mappings" ("canonical_game_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_contract_mappings_status" ON "venue_contract_mappings" ("status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "venue_market_stats" (
  "id" serial PRIMARY KEY,
  "venue" varchar(32) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "observed_at" timestamp with time zone NOT NULL,
  "volume_24h_usd" numeric(20, 4),
  "volume_total_usd" numeric(20, 4),
  "open_interest" numeric(20, 4),
  "trade_count" numeric(20, 0),
  "liquidity_usd" numeric(20, 4),
  "terms_effective_date" varchar(10) NOT NULL,
  "quarantined_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_market_stats_at" ON "venue_market_stats" ("venue", "contract_id", "observed_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "venue_book_snapshots" (
  "id" bigserial PRIMARY KEY,
  "venue" varchar(32) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "market_id" varchar(128) NOT NULL,
  "venue_ts" timestamp (3) with time zone NOT NULL,
  "received_at" timestamp (3) with time zone NOT NULL,
  "source" varchar(8) NOT NULL,
  "hash" varchar(128),
  "seq" bigint,
  "tick_size" numeric(10, 6),
  "bids" jsonb NOT NULL,
  "asks" jsonb NOT NULL,
  "terms_effective_date" varchar(10) NOT NULL,
  "quarantined_at" timestamp with time zone,
  CONSTRAINT "venue_book_snapshots_key" UNIQUE ("venue", "contract_id", "received_at", "source")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_book_snapshots_at" ON "venue_book_snapshots" ("venue", "contract_id", "received_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "venue_top_of_book" (
  "id" bigserial PRIMARY KEY,
  "venue" varchar(32) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "venue_ts" timestamp (3) with time zone NOT NULL,
  "received_at" timestamp (3) with time zone NOT NULL,
  "best_bid" numeric(10, 6),
  "best_ask" numeric(10, 6),
  "bid_size" numeric(20, 4),
  "ask_size" numeric(20, 4),
  "terms_effective_date" varchar(10) NOT NULL,
  "quarantined_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_top_of_book_at" ON "venue_top_of_book" ("venue", "contract_id", "received_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "venue_trades" (
  "id" bigserial PRIMARY KEY,
  "venue" varchar(32) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "venue_ts" timestamp (3) with time zone NOT NULL,
  "received_at" timestamp (3) with time zone NOT NULL,
  "price" numeric(10, 6) NOT NULL,
  "price_native" varchar(16) NOT NULL,
  "size" numeric(20, 4),
  "terms_effective_date" varchar(10) NOT NULL,
  "quarantined_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_trades_at" ON "venue_trades" ("venue", "contract_id", "received_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "venue_feed_heartbeats" (
  "id" serial PRIMARY KEY,
  "venue" varchar(32) NOT NULL,
  "at" timestamp (3) with time zone NOT NULL,
  "connected" boolean NOT NULL,
  "contracts" integer NOT NULL,
  "fresh" integer NOT NULL,
  "stale_contract_ids" jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_feed_heartbeats_at" ON "venue_feed_heartbeats" ("venue", "at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "venue_feed_incidents" (
  "id" serial PRIMARY KEY,
  "venue" varchar(32) NOT NULL,
  "at" timestamp (3) with time zone NOT NULL,
  "kind" varchar(16) NOT NULL,
  "contract_id" varchar(128),
  "detail" text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "venue_feed_incidents_at" ON "venue_feed_incidents" ("venue", "at");
