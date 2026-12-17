-- Review F-11: owner approvals for settlement overrides. Proposed with the
-- ops key, signed offline by the owner, used once. Never deleted; a used or
-- cancelled row never changes; the bound fields never change. Idempotent.
CREATE TABLE IF NOT EXISTS "override_authorizations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "chain_id" integer NOT NULL,
  "market_id" varchar(66) NOT NULL,
  "action" varchar(8) NOT NULL,
  "outcome" smallint,
  "evidence" text NOT NULL,
  "evidence_hash" varchar(66) NOT NULL,
  "note" text NOT NULL,
  "nonce" varchar(66) NOT NULL,
  "message" text NOT NULL,
  "proposed_at" timestamp with time zone NOT NULL,
  "not_before" timestamp with time zone NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "cancelled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "override_authorizations_nonce_uq" ON "override_authorizations" ("nonce");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mantua_guard_override_authorization() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'override authorizations are never deleted';
  END IF;
  IF OLD.used_at IS NOT NULL OR OLD.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'a used or cancelled override authorization never changes';
  END IF;
  IF NEW.chain_id IS DISTINCT FROM OLD.chain_id OR NEW.market_id IS DISTINCT FROM OLD.market_id
     OR NEW.action IS DISTINCT FROM OLD.action OR NEW.outcome IS DISTINCT FROM OLD.outcome
     OR NEW.evidence IS DISTINCT FROM OLD.evidence OR NEW.evidence_hash IS DISTINCT FROM OLD.evidence_hash
     OR NEW.note IS DISTINCT FROM OLD.note OR NEW.nonce IS DISTINCT FROM OLD.nonce
     OR NEW.message IS DISTINCT FROM OLD.message OR NEW.proposed_at IS DISTINCT FROM OLD.proposed_at
     OR NEW.not_before IS DISTINCT FROM OLD.not_before OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'the bound fields of an override authorization never change';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "override_authorizations_guard" ON "override_authorizations";
--> statement-breakpoint
CREATE TRIGGER "override_authorizations_guard" BEFORE UPDATE OR DELETE ON "override_authorizations" FOR EACH ROW EXECUTE FUNCTION mantua_guard_override_authorization();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "override_authorizations_no_truncate" ON "override_authorizations";
--> statement-breakpoint
CREATE TRIGGER "override_authorizations_no_truncate" BEFORE TRUNCATE ON "override_authorizations" FOR EACH STATEMENT EXECUTE FUNCTION mantua_guard_override_authorization();
