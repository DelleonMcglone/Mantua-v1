-- Multi-sport scheduling, P17: whether a game's start time is still to be
-- announced. The schedule feed marks such a game and stamps it at midnight
-- US Eastern, which the pages were showing as a 12:00 AM start. Written
-- only by the schedule sync; null on every other row. One nullable column,
-- no default, no backfill: existing rows are not rewritten. Idempotent per
-- the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "time_tbd" boolean;
