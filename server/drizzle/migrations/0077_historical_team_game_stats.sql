-- Multisport data strategy, P0: historical ingestion. Two new tables,
-- nothing rewritten. Idempotent per the 0009 convention.
--
-- data_ingestion_logs: one row per historical file read, with its source
-- (the data-source registry id), hash, counts and completeness report.
-- team_game_stats: one row per team per game from a historical dataset,
-- insert-only, with the game's start, the time this copy is known to have
-- existed and the time Mantua stored it, so research cannot look ahead.
-- start_time_known is false where the source gives the date only (NHL).
CREATE TABLE IF NOT EXISTS "data_ingestion_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "source_id" varchar(48) NOT NULL,
  "dataset" varchar(48) NOT NULL,
  "league_slug" varchar(16) NOT NULL,
  "season" smallint NOT NULL,
  "file_name" varchar(128) NOT NULL,
  "file_url" varchar(512) NOT NULL,
  "file_sha256" varchar(64),
  "file_bytes" bigint,
  "file_published_at" timestamp with time zone,
  "rows_read" integer DEFAULT 0 NOT NULL,
  "rows_valid" integer DEFAULT 0 NOT NULL,
  "rows_rejected" integer DEFAULT 0 NOT NULL,
  "rows_inserted" integer DEFAULT 0 NOT NULL,
  "rows_unchanged" integer DEFAULT 0 NOT NULL,
  "rows_revised" integer DEFAULT 0 NOT NULL,
  "status" varchar(12) NOT NULL,
  "completeness" jsonb,
  "error" varchar(512),
  "started_at" timestamp with time zone NOT NULL,
  "finished_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "data_ingestion_logs_source_idx"
  ON "data_ingestion_logs" ("source_id", "dataset", "league_slug", "season");

CREATE TABLE IF NOT EXISTS "team_game_stats" (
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
CREATE UNIQUE INDEX IF NOT EXISTS "team_game_stats_key"
  ON "team_game_stats" ("source_id", "provider_game_id", "provider_team_id");
CREATE INDEX IF NOT EXISTS "team_game_stats_league_time_idx"
  ON "team_game_stats" ("league_slug", "game_starts_at");
CREATE INDEX IF NOT EXISTS "team_game_stats_team_idx"
  ON "team_game_stats" ("league_slug", "provider_team_id", "game_starts_at");
