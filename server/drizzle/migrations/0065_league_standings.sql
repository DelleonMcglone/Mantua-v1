-- Multi-sport scheduling, P12 (owner's choice 2026-12-14): one row per
-- schedule league with its standings table as the feed last published it.
-- Written only by the schedule sync's standings pass. New table only; no
-- existing table or row is touched. Idempotent per the 0009 convention.
CREATE TABLE IF NOT EXISTS "league_standings" (
  "league_slug" varchar(32) PRIMARY KEY NOT NULL,
  "season" varchar(96) NOT NULL,
  "groups" jsonb NOT NULL,
  "fetched_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
