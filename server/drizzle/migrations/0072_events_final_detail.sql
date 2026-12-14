-- Multi-sport scheduling, P69: how a finished game ended when it went
-- past regular time, in the schedule feed's own short words ("Final/OT",
-- "Final/SO", "Final/2OT", "Final/10", "AET"). Written only by the
-- schedule sync, only for a final game, and kept once stored; null for a
-- game that ended in regular time and on every other row.
-- One nullable column, no default, no backfill: existing rows are not
-- rewritten. Idempotent per the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "final_detail" varchar(16);
