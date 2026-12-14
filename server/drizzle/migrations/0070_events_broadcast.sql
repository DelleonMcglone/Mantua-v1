-- Multi-sport scheduling, P30: the national television or streaming
-- networks showing a game in the United States, as the schedule feed lists
-- them ("NBC", "ABC, ESPN"). Written only by the schedule sync; null when
-- the feed names none and on every other row. One nullable column, no
-- default, no backfill: existing rows are not rewritten. Idempotent per
-- the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "broadcast" varchar(64);
