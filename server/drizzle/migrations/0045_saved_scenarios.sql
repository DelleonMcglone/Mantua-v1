-- Task 019 — the owner's named "what if" scenarios: definitions only
-- (a name, a version and the overrides), append-only so a re-run each week
-- uses a known version. Scenario RESULTS are hypothetical and are never
-- stored. Operator-only. Idempotent (IF NOT EXISTS) per the 0009 rule.
CREATE TABLE IF NOT EXISTS "saved_scenarios" (
  "id" serial PRIMARY KEY,
  "name" varchar(64) NOT NULL,
  "version" integer NOT NULL,
  "overrides" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "saved_scenarios_key" UNIQUE ("name", "version")
);
