-- Track D1: every status and score a game has been seen with, append-only,
-- so "what did we know at time T" is answerable for finals and corrections
-- without reading resolutions.source_payload. A row is written only when a
-- game's (status, home score, away score, start) differs from its latest
-- revision; observed_at is when Mantua first saw that copy, source_time the
-- feed's own time when it gives one (none does today). The events row stays
-- the current copy and is unchanged. Idempotent per the 0009 convention.
CREATE TABLE IF NOT EXISTS "event_revisions" (
  "id" bigserial PRIMARY KEY,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE RESTRICT,
  "provider" varchar(32) NOT NULL,
  "status" varchar(16) NOT NULL,
  "home_score" integer,
  "away_score" integer,
  "starts_at" timestamp with time zone NOT NULL,
  "content_hash" varchar(64) NOT NULL,
  "source_time" timestamp with time zone,
  "observed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_revisions_event_at" ON "event_revisions" ("event_id", "observed_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mantua_refuse_event_revision_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'event_revisions is append-only (Track D1): % refused', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS event_revisions_immutable ON "event_revisions";
--> statement-breakpoint
CREATE TRIGGER event_revisions_immutable
  BEFORE UPDATE OR DELETE ON "event_revisions"
  FOR EACH ROW EXECUTE FUNCTION mantua_refuse_event_revision_mutation();
