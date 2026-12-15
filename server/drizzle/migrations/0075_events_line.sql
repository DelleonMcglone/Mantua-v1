-- Multisport market parity (owner, 2026-12-15): the sportsbook line on a
-- schedule league's game, from the schedule feed's odds block. The posted
-- moneyline with the vig removed, in basis points: home, and the draw for a
-- sport whose result can be level (soccer). Away is what is left.
-- Written only by the schedule sync, only while the game is still to be
-- played and the feed posts a line; kept once stored. Null on every other
-- row, including every NFL row (the NFL pipeline has its own columns).
-- Four nullable columns, no default, no backfill: existing rows are not
-- rewritten. Idempotent per the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "line_home_bps" integer;
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "line_draw_bps" integer;
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "line_book" varchar(32);
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "line_at" timestamp with time zone;
