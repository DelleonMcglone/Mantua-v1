-- Age gating and US geofencing, phases 1 to 3: what users declared about
-- their age, the reviewed status of each jurisdiction, and every recorded
-- eligibility decision. All three are insert-only: a row is never updated,
-- and only the removal of a whole user account removes that user's rows.
-- A jurisdiction with no policy row is UNREVIEWED. Idempotent.
CREATE TABLE IF NOT EXISTS "age_attestation_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "kind" varchar(16) NOT NULL,
  "source" varchar(8) NOT NULL,
  "age_threshold" smallint,
  "attestation_version" varchar(16),
  "terms_version" varchar(16),
  "privacy_version" varchar(16),
  "reviewer" varchar(128),
  "note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "age_attestation_events_kind_ck" CHECK ("kind" IN ('confirmed', 'declined', 'underage', 'invalidated', 'review_cleared')),
  CONSTRAINT "age_attestation_events_source_ck" CHECK ("source" IN ('user', 'review')),
  CONSTRAINT "age_attestation_events_confirmed_ck" CHECK ("kind" <> 'confirmed' OR ("age_threshold" IS NOT NULL AND "age_threshold" >= 18 AND "attestation_version" IS NOT NULL AND "terms_version" IS NOT NULL AND "privacy_version" IS NOT NULL)),
  CONSTRAINT "age_attestation_events_review_ck" CHECK ("source" <> 'review' OR ("reviewer" IS NOT NULL AND "note" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "age_attestation_events_user_idx" ON "age_attestation_events" ("user_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "jurisdiction_policies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "policy_version" integer NOT NULL,
  "jurisdiction" varchar(8) NOT NULL,
  "product" varchar(32) NOT NULL,
  "status" varchar(12) NOT NULL,
  "min_age" smallint NOT NULL,
  "age_assurance" varchar(24) NOT NULL,
  "obligations" text,
  "effective_from" timestamp with time zone NOT NULL,
  "effective_to" timestamp with time zone,
  "legal_basis" text,
  "evidence" text,
  "reviewer" varchar(128) NOT NULL,
  "next_review_date" date,
  "note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "jurisdiction_policies_policy_version_unique" UNIQUE ("policy_version"),
  CONSTRAINT "jurisdiction_policies_status_ck" CHECK ("status" IN ('ALLOWED', 'RESTRICTED', 'UNREVIEWED', 'SUSPENDED')),
  CONSTRAINT "jurisdiction_policies_min_age_ck" CHECK ("min_age" >= 18),
  CONSTRAINT "jurisdiction_policies_assurance_ck" CHECK ("age_assurance" IN ('self_attestation', 'additional_verification')),
  CONSTRAINT "jurisdiction_policies_allowed_ck" CHECK ("status" <> 'ALLOWED' OR ("legal_basis" IS NOT NULL AND "evidence" IS NOT NULL AND "next_review_date" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jurisdiction_policies_lookup_idx" ON "jurisdiction_policies" ("jurisdiction", "product", "policy_version");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "eligibility_decisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "action" varchar(16) NOT NULL,
  "allowed" boolean NOT NULL,
  "reason_code" varchar(40) NOT NULL,
  "age_threshold" smallint,
  "attestation_version" varchar(16),
  "terms_version" varchar(16),
  "privacy_version" varchar(16),
  "jurisdiction" varchar(8),
  "policy_version" integer,
  "geolocation_ref" varchar(128),
  "verification_ref" varchar(128),
  "correlation_id" varchar(64) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "eligibility_decisions_user_idx" ON "eligibility_decisions" ("user_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "eligibility_decisions_reason_idx" ON "eligibility_decisions" ("reason_code", "created_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mantua_guard_eligibility_record() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'eligibility records are insert-only: record a new row instead';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "age_attestation_events_no_update" ON "age_attestation_events";
--> statement-breakpoint
CREATE TRIGGER "age_attestation_events_no_update" BEFORE UPDATE ON "age_attestation_events" FOR EACH ROW EXECUTE FUNCTION mantua_guard_eligibility_record();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "jurisdiction_policies_no_change" ON "jurisdiction_policies";
--> statement-breakpoint
CREATE TRIGGER "jurisdiction_policies_no_change" BEFORE UPDATE OR DELETE ON "jurisdiction_policies" FOR EACH ROW EXECUTE FUNCTION mantua_guard_eligibility_record();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "jurisdiction_policies_no_truncate" ON "jurisdiction_policies";
--> statement-breakpoint
CREATE TRIGGER "jurisdiction_policies_no_truncate" BEFORE TRUNCATE ON "jurisdiction_policies" FOR EACH STATEMENT EXECUTE FUNCTION mantua_guard_eligibility_record();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "eligibility_decisions_no_update" ON "eligibility_decisions";
--> statement-breakpoint
CREATE TRIGGER "eligibility_decisions_no_update" BEFORE UPDATE ON "eligibility_decisions" FOR EACH ROW EXECUTE FUNCTION mantua_guard_eligibility_record();
