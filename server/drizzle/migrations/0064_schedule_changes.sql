-- Multi-sport scheduling, P1: a log of schedule changes the sync noticed
-- (a game moved, postponed, cancelled, or back on). Append-only, written
-- only by the schedule sync, for schedule leagues only. New table only; no
-- existing table or row is touched. Idempotent per the 0009 convention.
CREATE TABLE IF NOT EXISTS "schedule_changes" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "league_slug" varchar(32) NOT NULL,
  "provider_event_id" varchar(128) NOT NULL,
  "kind" varchar(16) NOT NULL,
  "old_starts_at" timestamp with time zone NOT NULL,
  "new_starts_at" timestamp with time zone NOT NULL,
  "old_status" varchar(24) NOT NULL,
  "new_status" varchar(24) NOT NULL,
  "detected_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "schedule_changes_league_detected_idx"
  ON "schedule_changes" ("league_slug", "detected_at");
CREATE INDEX IF NOT EXISTS "schedule_changes_event_idx"
  ON "schedule_changes" ("provider_event_id");
