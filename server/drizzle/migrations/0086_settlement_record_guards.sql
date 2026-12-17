-- Review F-16: the settlement record and the money ledgers cannot be
-- rewritten or wiped by the app's own queries.
--
--  - `resolutions` (one row per on-chain settlement action, with its
--    evidence) is insert-only: no UPDATE, DELETE or TRUNCATE.
--  - `resolution_reviews` changes state by design, but a review is never
--    deleted or truncated.
--  - The ledgers that are already insert-only row by row also refuse
--    TRUNCATE, which row triggers do not see.
--
-- This stops a bug or an injected query running as the app role. It does
-- NOT stop a stolen database owner credential, which can drop a trigger:
-- that needs a separate migration-owner role (owner action, recorded in
-- the review report). Idempotent per the 0009 convention.
CREATE OR REPLACE FUNCTION mantua_refuse_settlement_record_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'settlement records are append-only (%: % on %)', TG_NAME, TG_OP, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "resolutions_no_change" ON "resolutions";
--> statement-breakpoint
CREATE TRIGGER "resolutions_no_change" BEFORE UPDATE OR DELETE ON "resolutions" FOR EACH ROW EXECUTE FUNCTION mantua_refuse_settlement_record_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "resolution_reviews_no_delete" ON "resolution_reviews";
--> statement-breakpoint
CREATE TRIGGER "resolution_reviews_no_delete" BEFORE DELETE ON "resolution_reviews" FOR EACH ROW EXECUTE FUNCTION mantua_refuse_settlement_record_mutation();
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'resolutions', 'resolution_reviews', 'market_rule_snapshots', 'event_revisions',
    'ledger_events', 'pnl_records', 'trade_calls', 'theses', 'portfolio_audit_log'
  ] LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_no_truncate', t);
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mantua_refuse_settlement_record_mutation()',
        t || '_no_truncate', t
      );
    END IF;
  END LOOP;
END $$;
