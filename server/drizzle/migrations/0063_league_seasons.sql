-- Multi-sport scheduling (owner's spec 2026-12-13): one row per registry
-- league with the season the schedule feed describes and, between seasons,
-- the next season's opening date. Written only by the schedule sync. New
-- table only; no existing table or row is touched. Idempotent per the 0009
-- convention.
CREATE TABLE IF NOT EXISTS "league_seasons" (
  "league_slug" varchar(32) PRIMARY KEY NOT NULL,
  "season" varchar(64) NOT NULL,
  "season_year" integer,
  "season_starts_at" timestamp with time zone,
  "season_ends_at" timestamp with time zone,
  "phase" varchar(16),
  "phase_name" varchar(64),
  "calendar" jsonb NOT NULL,
  "facts_fetched_at" timestamp with time zone NOT NULL,
  "games_synced_at" timestamp with time zone,
  "next_season_label" varchar(96),
  "next_season_starts_at" timestamp with time zone,
  "next_date_confirmed" boolean DEFAULT false NOT NULL,
  "next_date_source" varchar(200),
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
