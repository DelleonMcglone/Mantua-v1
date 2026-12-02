-- Weather in the analysis (owner, 2026-11-29): where each game is played,
-- as the feed says, so a neutral-site or moved game is not read as the
-- home team's stadium. Idempotent per the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "venue_name" varchar(120);
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "venue_indoor" boolean;
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "neutral_site" boolean;
