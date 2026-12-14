-- Multi-sport scheduling, P80: a finished game settled by a penalty
-- shootout keeps each side's shootout score from the schedule feed
-- (competitors[].shootoutScore: Manchester City 4, Brighton 3 after 2-2).
-- Written only by the schedule sync, only for a final game, both or
-- neither, and kept once stored; null on every other row.
-- Two nullable columns, no default, no backfill: existing rows are not
-- rewritten. Idempotent per the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "home_shootout" smallint;
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "away_shootout" smallint;
