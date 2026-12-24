-- Model usage records (capability plan section 10): one row per model call
-- that reached a provider. No column can hold content: every text column is a
-- closed list or a short identifier, and there is no error text and no JSON.
-- No column identifies a person either: a row can never be edited or deleted,
-- so it holds no user, account, wallet, session or chat id. Both ids are
-- random (version 4) UUIDs, which the CHECKs below hold to that form.
-- A null count is one the provider did not usably report; a null cost is
-- unpriced, never free. NaN is refused by name because numeric 'NaN' >= 0.
-- Insert-only, the guards of 0086 and 0091. Idempotent.
CREATE TABLE IF NOT EXISTS "model_usage" (
  "call_id" uuid PRIMARY KEY NOT NULL,
  "request_id" uuid NOT NULL,
  "called_at" timestamp (3) with time zone NOT NULL,
  "surface" varchar(16) NOT NULL,
  "provider" varchar(40) NOT NULL,
  "model" varchar(64),
  "outcome" varchar(8) NOT NULL,
  "failure_kind" varchar(20),
  "usage_status" varchar(10) NOT NULL,
  "input_tokens" bigint,
  "output_tokens" bigint,
  "cache_read_tokens" bigint,
  "cache_write_5m_tokens" bigint,
  "cache_write_1h_tokens" bigint,
  "price_version" varchar(40),
  "cost_usd" numeric(24, 12),
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "model_usage_random_ids_ck" CHECK ("call_id"::text ~ '^.{14}4.{4}[89ab]' AND "request_id"::text ~ '^.{14}4.{4}[89ab]'),
  CONSTRAINT "model_usage_called_at_ck" CHECK (isfinite("called_at")),
  CONSTRAINT "model_usage_surface_ck" CHECK ("surface" IN ('ops_assistant', 'home_chat', 'sports_agent', 'support_chat', 'research_agents', 'eval')),
  CONSTRAINT "model_usage_provider_ck" CHECK ("provider" ~ '^[A-Za-z][A-Za-z0-9._-]*$'),
  CONSTRAINT "model_usage_model_ck" CHECK ("model" ~ '^[A-Za-z][A-Za-z0-9._:/-]*$'),
  CONSTRAINT "model_usage_price_version_ck" CHECK ("price_version" ~ '^[a-z0-9][a-z0-9._-]*$'),
  CONSTRAINT "model_usage_outcome_ck" CHECK ("outcome" IN ('ok', 'refused', 'failed')),
  CONSTRAINT "model_usage_failure_kind_ck" CHECK ("failure_kind" IN ('billing_exhausted', 'rate_limited', 'outage', 'auth', 'invalid_request', 'malformed_response', 'unknown')),
  CONSTRAINT "model_usage_failure_ck" CHECK (("outcome" = 'failed') = ("failure_kind" IS NOT NULL)),
  CONSTRAINT "model_usage_usage_status_ck" CHECK ("usage_status" IN ('reported', 'missing', 'malformed')),
  CONSTRAINT "model_usage_tokens_ck" CHECK (
    "input_tokens" BETWEEN 0 AND 1000000000 AND "output_tokens" BETWEEN 0 AND 1000000000
    AND "cache_read_tokens" BETWEEN 0 AND 1000000000
    AND "cache_write_5m_tokens" BETWEEN 0 AND 1000000000 AND "cache_write_1h_tokens" BETWEEN 0 AND 1000000000
  ),
  CONSTRAINT "model_usage_reported_ck" CHECK (("usage_status" = 'reported') = (num_nulls("input_tokens", "output_tokens", "cache_read_tokens", "cache_write_5m_tokens", "cache_write_1h_tokens") = 0)),
  CONSTRAINT "model_usage_cost_ck" CHECK ("cost_usd" >= 0 AND "cost_usd" <> 'NaN'),
  CONSTRAINT "model_usage_priced_ck" CHECK (("cost_usd" IS NULL) = ("price_version" IS NULL) AND ("cost_usd" IS NULL OR ("usage_status" = 'reported' AND "model" IS NOT NULL)))
);
--> statement-breakpoint
COMMENT ON TABLE "model_usage" IS 'One row per model call, kept indefinitely and append-only. Holds no content and nothing that identifies a person. request_id must be a fresh random id, never derived from a user, session, wallet or chat.';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_usage_called_at_idx" ON "model_usage" ("called_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mantua_refuse_model_usage_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'model_usage is append-only: % refused', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "model_usage_no_change" ON "model_usage";
--> statement-breakpoint
CREATE TRIGGER "model_usage_no_change" BEFORE UPDATE OR DELETE ON "model_usage" FOR EACH ROW EXECUTE FUNCTION mantua_refuse_model_usage_mutation();
--> statement-breakpoint
-- A row trigger never fires for TRUNCATE, so it needs its own refusal.
DROP TRIGGER IF EXISTS "model_usage_no_truncate" ON "model_usage";
--> statement-breakpoint
CREATE TRIGGER "model_usage_no_truncate" BEFORE TRUNCATE ON "model_usage" FOR EACH STATEMENT EXECUTE FUNCTION mantua_refuse_model_usage_mutation();
