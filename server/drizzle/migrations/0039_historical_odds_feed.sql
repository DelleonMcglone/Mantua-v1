-- Task 001 (D-152): the historical odds and sportsbook consensus feed.
-- Six tables: the canonical schedule, the provider→canonical game map, raw
-- odds exactly as received, no-vig moneyline probabilities, the consensus
-- per game per snapshot, and the fetch ledger. Natural unique keys make a
-- backfill re-run insert nothing twice.
--
-- Idempotent (IF NOT EXISTS) per the 0009 convention.

CREATE TABLE IF NOT EXISTS "canonical_games" (
	"game_id" varchar(32) PRIMARY KEY NOT NULL,
	"season" integer NOT NULL,
	"week" integer NOT NULL,
	"season_type" varchar(8) NOT NULL,
	"home_team_key" varchar(16) NOT NULL,
	"away_team_key" varchar(16) NOT NULL,
	"kickoff_at" timestamp with time zone NOT NULL,
	"neutral_site" boolean DEFAULT false NOT NULL,
	"espn_event_id" varchar(32),
	"home_score" integer,
	"away_score" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "canonical_games_season_idx" ON "canonical_games" USING btree ("season","season_type");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "game_mapping" (
	"provider" varchar(32) NOT NULL,
	"provider_event_id" varchar(64) NOT NULL,
	"canonical_game_id" varchar(32),
	"status" varchar(16) NOT NULL,
	"match_method" varchar(32) NOT NULL,
	"provider_home_name" varchar(96) NOT NULL,
	"provider_away_name" varchar(96) NOT NULL,
	"provider_commence_at" timestamp with time zone NOT NULL,
	"home_away_swapped" boolean DEFAULT false NOT NULL,
	"kickoff_delta_minutes" integer,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_mapping_provider_provider_event_id_pk" PRIMARY KEY("provider","provider_event_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "game_mapping_canonical_idx" ON "game_mapping" USING btree ("canonical_game_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "game_mapping_status_idx" ON "game_mapping" USING btree ("status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "raw_odds_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" varchar(32) NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"provider_event_id" varchar(64) NOT NULL,
	"canonical_game_id" varchar(32),
	"commence_at" timestamp with time zone NOT NULL,
	"home_team_name" varchar(96) NOT NULL,
	"away_team_name" varchar(96) NOT NULL,
	"bookmaker_key" varchar(48) NOT NULL,
	"bookmaker_last_update" timestamp with time zone,
	"market_key" varchar(16) NOT NULL,
	"outcomes" jsonb NOT NULL,
	"in_play" boolean DEFAULT false NOT NULL,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "raw_odds_snapshots_key" ON "raw_odds_snapshots" USING btree ("provider","as_of","provider_event_id","bookmaker_key","market_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "raw_odds_snapshots_game_idx" ON "raw_odds_snapshots" USING btree ("canonical_game_id","as_of");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "no_vig_probabilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" varchar(32) NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"provider_event_id" varchar(64) NOT NULL,
	"canonical_game_id" varchar(32),
	"bookmaker_key" varchar(48) NOT NULL,
	"raw_home_price" integer NOT NULL,
	"raw_away_price" integer NOT NULL,
	"home_implied" numeric(9, 7) NOT NULL,
	"away_implied" numeric(9, 7) NOT NULL,
	"overround" numeric(9, 7) NOT NULL,
	"no_vig_method" varchar(16) NOT NULL,
	"home_prob" numeric(9, 7) NOT NULL,
	"away_prob" numeric(9, 7) NOT NULL,
	"in_play" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "no_vig_probabilities_key" ON "no_vig_probabilities" USING btree ("provider","as_of","provider_event_id","bookmaker_key","no_vig_method");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "no_vig_probabilities_game_idx" ON "no_vig_probabilities" USING btree ("canonical_game_id","as_of");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "consensus_probabilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"canonical_game_id" varchar(32) NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"kickoff_at" timestamp with time zone NOT NULL,
	"provider" varchar(32) NOT NULL,
	"aggregate_method" varchar(16) NOT NULL,
	"no_vig_method" varchar(16) NOT NULL,
	"home_prob" numeric(9, 7) NOT NULL,
	"away_prob" numeric(9, 7) NOT NULL,
	"book_count" integer NOT NULL,
	"books" jsonb NOT NULL,
	"flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "consensus_probabilities_key" ON "consensus_probabilities" USING btree ("canonical_game_id","as_of","provider","aggregate_method","no_vig_method");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "consensus_probabilities_asof_idx" ON "consensus_probabilities" USING btree ("canonical_game_id","as_of");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "odds_snapshot_fetches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" varchar(32) NOT NULL,
	"mode" varchar(16) NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"snapshot_at" timestamp with time zone NOT NULL,
	"events" integer NOT NULL,
	"raw_rows" integer NOT NULL,
	"rejected" integer DEFAULT 0 NOT NULL,
	"credits_remaining" integer,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "odds_snapshot_fetches_key" ON "odds_snapshot_fetches" USING btree ("provider","mode","requested_at");
