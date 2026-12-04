-- Team totals for a game in progress or just finished (owner, 2026-12-03:
-- first downs and time of possession in the chat). The feed's box score for
-- both teams, replaced on each live tick: {provider, fetchedAt, home, away}
-- with each side a stat name -> display value map. Null until a tick has
-- read the game. Idempotent per the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "team_totals" jsonb;
