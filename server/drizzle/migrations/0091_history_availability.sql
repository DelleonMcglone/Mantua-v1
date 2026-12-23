-- DATA-03. Do not backdate legacy rows. The database insert clock is an
-- availability proxy, not a claim about source publication or commit time.
ALTER TABLE event_revisions ADD COLUMN IF NOT EXISTS available_at timestamptz;
--> statement-breakpoint
ALTER TABLE event_revisions ALTER COLUMN available_at SET DEFAULT clock_timestamp();
--> statement-breakpoint
ALTER TABLE event_line_history ADD COLUMN IF NOT EXISTS available_at timestamptz,
  ADD COLUMN IF NOT EXISTS content_hash varchar(64);
--> statement-breakpoint
ALTER TABLE event_line_history ALTER COLUMN available_at SET DEFAULT clock_timestamp();
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS event_line_history_league_open_uq
  ON event_line_history(provider, league_slug, provider_event_id, book) WHERE kind = 'open';
--> statement-breakpoint
DROP INDEX IF EXISTS event_line_history_open_uq;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mantua_refuse_line_history_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'event_line_history is append-only: % refused', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS event_line_history_immutable ON event_line_history;
--> statement-breakpoint
CREATE TRIGGER event_line_history_immutable BEFORE UPDATE OR DELETE ON event_line_history
  FOR EACH ROW EXECUTE FUNCTION mantua_refuse_line_history_mutation();
--> statement-breakpoint
-- A row trigger never fires for TRUNCATE, so append-only needs its own
-- statement-level refusal (the same pattern as migrations 0086 and 0090).
DROP TRIGGER IF EXISTS event_line_history_no_truncate ON event_line_history;
--> statement-breakpoint
CREATE TRIGGER event_line_history_no_truncate BEFORE TRUNCATE ON event_line_history
  FOR EACH STATEMENT EXECUTE FUNCTION mantua_refuse_line_history_mutation();
