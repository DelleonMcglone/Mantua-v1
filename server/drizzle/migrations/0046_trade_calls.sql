-- Task 020 — the record of every trade quality call. Insert-only: a
-- trigger refuses any UPDATE or DELETE, so a recorded call cannot be
-- edited afterwards. A re-assessment or a wait's expiry is a new row
-- linked to the one before. A check refuses any call dated at or after
-- kickoff; a wait's expiry is the one row made after it. Operator-only.
-- Idempotent per the 0009 rule.
CREATE TABLE IF NOT EXISTS "trade_calls" (
  "id" serial PRIMARY KEY,
  "contract_id" varchar(128) NOT NULL,
  "side" varchar(3) NOT NULL,
  "game_id" varchar(32) NOT NULL,
  "as_of" timestamp (3) with time zone NOT NULL,
  "kickoff_at" timestamp (3) with time zone NOT NULL,
  "kind" varchar(16) NOT NULL,
  "call" varchar(16) NOT NULL,
  "rules_version" integer NOT NULL,
  "trigger_at" timestamp (3) with time zone,
  "previous_id" integer,
  "facts" jsonb NOT NULL,
  "assessment" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "trade_calls_before_kickoff" CHECK ("kind" = 'expiry' OR "as_of" < "kickoff_at")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trade_calls_contract" ON "trade_calls" ("contract_id", "side", "id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trade_calls_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'trade_calls is insert-only: a recorded call is never edited or deleted';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trade_calls_no_change" ON "trade_calls";
--> statement-breakpoint
CREATE TRIGGER "trade_calls_no_change" BEFORE UPDATE OR DELETE ON "trade_calls" FOR EACH ROW EXECUTE FUNCTION trade_calls_immutable();
