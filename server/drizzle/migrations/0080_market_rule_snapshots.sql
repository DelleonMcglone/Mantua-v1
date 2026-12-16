-- Track A3: the settlement terms each market opened under. One row per
-- market, written when the market row is first stored, never changed:
-- rule set id, version, the sha256 of its terms, and the terms as text
-- (lib/settlement-rules/rulebook.ts). Settlement holds a market for a
-- person when its recorded hash no longer matches its rule set. Markets
-- created before this migration have no row and settle as before.
-- Idempotent per the 0009 convention.
CREATE TABLE IF NOT EXISTS "market_rule_snapshots" (
  "market_id" varchar(66) PRIMARY KEY NOT NULL REFERENCES "markets"("market_id") ON DELETE RESTRICT,
  "rule_set_id" varchar(48) NOT NULL,
  "rule_version" integer NOT NULL,
  "rule_hash" varchar(64) NOT NULL,
  "terms" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mantua_refuse_rule_snapshot_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'market_rule_snapshots is append-only (Track A3): % refused', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS market_rule_snapshots_immutable ON "market_rule_snapshots";
--> statement-breakpoint
CREATE TRIGGER market_rule_snapshots_immutable
  BEFORE UPDATE OR DELETE ON "market_rule_snapshots"
  FOR EACH ROW EXECUTE FUNCTION mantua_refuse_rule_snapshot_mutation();
