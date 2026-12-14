-- Multi-sport scheduling, P26: the name of the event a game belongs to, as
-- the schedule feed gives it ("Rose Bowl Game", "World Series - Game 5").
-- Written only by the schedule sync; null for an ordinary game and on
-- every other row. One nullable column, no default, no backfill: existing
-- rows are not rewritten. Idempotent per the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "event_note" text;
