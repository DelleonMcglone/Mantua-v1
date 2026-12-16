-- Multisport data strategy: store the source's corrections. One new table,
-- nothing rewritten. Idempotent per the 0009 convention.
--
-- team_game_stat_revisions: when a re-read finds different values for a
-- team-game row already in team_game_stats, the corrected copy is stored
-- here, insert-only, with the time that copy is known to have existed.
-- The first copy stays in team_game_stats untouched, so research that asks
-- "what was known at time T" can still see what was known then. The latest
-- copy of a row is the revision with the latest available_at, else the
-- team_game_stats row.
CREATE TABLE IF NOT EXISTS "team_game_stat_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "source_id" varchar(48) NOT NULL,
  "league_slug" varchar(16) NOT NULL,
  "season" smallint NOT NULL,
  "season_type" varchar(12) NOT NULL,
  "provider_game_id" varchar(32) NOT NULL,
  "provider_team_id" varchar(32) NOT NULL,
  "provider_opponent_id" varchar(32) NOT NULL,
  "team_abbreviation" varchar(16),
  "is_home" boolean NOT NULL,
  "team_score" smallint NOT NULL,
  "opponent_score" smallint NOT NULL,
  "stats" jsonb NOT NULL,
  "content_hash" varchar(64) NOT NULL,
  "game_starts_at" timestamp with time zone NOT NULL,
  "start_time_known" boolean DEFAULT true NOT NULL,
  "available_at" timestamp with time zone NOT NULL,
  "ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
  "ingestion_log_id" uuid REFERENCES "data_ingestion_logs"("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "team_game_stat_revisions_key"
  ON "team_game_stat_revisions" ("source_id", "provider_game_id", "provider_team_id", "content_hash", "available_at");
CREATE INDEX IF NOT EXISTS "team_game_stat_revisions_season_idx"
  ON "team_game_stat_revisions" ("source_id", "season");
