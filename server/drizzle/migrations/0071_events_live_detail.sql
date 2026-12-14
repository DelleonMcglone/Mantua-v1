-- Multi-sport scheduling, P65: where a game being played stands, in the
-- schedule feed's own short words ("End of 2nd", "5:12 - 3rd", "Top 7th",
-- "67'"). Written only by the schedule sync, and only while the feed says
-- the game is in play; null at every other time and on every other row.
-- One nullable column, no default, no backfill: existing rows are not
-- rewritten. Idempotent per the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "live_detail" varchar(32);
