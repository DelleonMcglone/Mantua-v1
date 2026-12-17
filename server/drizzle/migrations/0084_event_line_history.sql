-- Audit A-3: append-only sportsbook line history per schedule game and book
-- (opening line once, then each change of the latest line). Additive only;
-- no existing row changes. Idempotent per the 0009 convention.
CREATE TABLE IF NOT EXISTS "event_line_history" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "provider" varchar(32) NOT NULL,
  "provider_event_id" varchar(64) NOT NULL,
  "league_slug" varchar(16) NOT NULL,
  "book" varchar(32) NOT NULL,
  "kind" varchar(8) NOT NULL,
  "home_bps" integer NOT NULL,
  "draw_bps" integer,
  "away_bps" integer NOT NULL,
  "starts_at" timestamp with time zone NOT NULL,
  "read_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_line_history_game" ON "event_line_history" ("provider","provider_event_id","book","read_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_line_history_league" ON "event_line_history" ("league_slug","starts_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "event_line_history_open_uq" ON "event_line_history" ("provider","provider_event_id","book") WHERE kind = 'open';
