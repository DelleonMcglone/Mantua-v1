-- Multisport market parity, game weather (owner, 2026-12-15): where a
-- schedule league's game is played, from the schedule feed's venue
-- address: its city, its state (a name or a code, as the feed gives it)
-- and its country. The weather reader finds the city's point in the
-- Census Gazetteer and asks the US National Weather Service for a US game.
-- Written only by the schedule sync; kept once stored. Null on every other
-- row, including every NFL row (the NFL reads its own stadium table).
-- Three nullable columns, no default, no backfill: existing rows are not
-- rewritten. Idempotent per the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "venue_city" varchar(64);
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "venue_state" varchar(32);
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "venue_country" varchar(32);
