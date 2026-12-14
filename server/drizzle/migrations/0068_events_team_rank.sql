-- Multi-sport scheduling, P23: each side's national ranking (1 to 25) in a
-- college game, as the schedule feed gives it for that game. Written only
-- by the schedule sync; null for an unranked side and on every other row.
-- Two nullable columns, no default, no backfill: existing rows are not
-- rewritten. Idempotent per the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "home_rank" smallint;
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "away_rank" smallint;
