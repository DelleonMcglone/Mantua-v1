-- Task 016 — fee schedule versions the monitor detects from a venue's own
-- published fee parameters (append-only; the reviewed versions live in
-- docs/venues/fee-schedules/). Operator-only. Idempotent (IF NOT EXISTS)
-- per the 0009 rule.
CREATE TABLE IF NOT EXISTS "fee_schedule_versions" (
  "id" serial PRIMARY KEY,
  "venue" varchar(32) NOT NULL,
  "version" integer NOT NULL,
  "valid_from" timestamp (3) with time zone NOT NULL,
  "retrieved_at" timestamp (3) with time zone NOT NULL,
  "schedule" jsonb NOT NULL,
  "diff" jsonb NOT NULL,
  "review_status" varchar(16) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "fee_schedule_versions_key" UNIQUE ("venue", "version")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fee_schedule_versions_review" ON "fee_schedule_versions" ("review_status");
