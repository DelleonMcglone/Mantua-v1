-- Task 021 — investment theses and their lifecycle. Both tables are
-- insert-only: a trigger refuses any UPDATE or DELETE. `theses` holds
-- every version of a thesis, each linked to the one before, and a check
-- refuses a version dated at or after kickoff. `thesis_events` holds each
-- state a thesis moved to (draft, active, invalidated, settled, reviewed)
-- with its detail; the review is the detail of `reviewed`. Operator-only.
-- Idempotent per the 0009 rule.
CREATE TABLE IF NOT EXISTS "theses" (
  "id" serial PRIMARY KEY,
  "contract_id" varchar(128) NOT NULL,
  "side" varchar(3) NOT NULL,
  "game_id" varchar(32) NOT NULL,
  "as_of" timestamp (3) with time zone NOT NULL,
  "kickoff_at" timestamp (3) with time zone NOT NULL,
  "version" integer NOT NULL,
  "previous_id" integer,
  "call" varchar(16) NOT NULL,
  "rules_version" integer NOT NULL,
  "key" jsonb NOT NULL,
  "changes" jsonb NOT NULL,
  "thesis" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "theses_before_kickoff" CHECK ("as_of" < "kickoff_at")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "theses_contract" ON "theses" ("contract_id", "side", "id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "thesis_events" (
  "id" serial PRIMARY KEY,
  "contract_id" varchar(128) NOT NULL,
  "side" varchar(3) NOT NULL,
  "thesis_id" integer NOT NULL,
  "state" varchar(16) NOT NULL,
  "at" timestamp (3) with time zone NOT NULL,
  "detail" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "thesis_events_contract" ON "thesis_events" ("contract_id", "side", "id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION theses_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'theses are insert-only: a recorded thesis or event is never edited or deleted';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "theses_no_change" ON "theses";
--> statement-breakpoint
CREATE TRIGGER "theses_no_change" BEFORE UPDATE OR DELETE ON "theses" FOR EACH ROW EXECUTE FUNCTION theses_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "thesis_events_no_change" ON "thesis_events";
--> statement-breakpoint
CREATE TRIGGER "thesis_events_no_change" BEFORE UPDATE OR DELETE ON "thesis_events" FOR EACH ROW EXECUTE FUNCTION theses_immutable();
