-- Task 013 — contract specifications (append-only versions, valid from
-- their retrieval time) and settlement checks. Operator-only. Idempotent
-- (IF NOT EXISTS) per the 0009 rule.
CREATE TABLE IF NOT EXISTS "contract_spec_versions" (
  "id" serial PRIMARY KEY,
  "venue" varchar(32) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "version" integer NOT NULL,
  "valid_from" timestamp (3) with time zone NOT NULL,
  "raw_hash" varchar(64) NOT NULL,
  "spec" jsonb NOT NULL,
  "complete" boolean NOT NULL,
  "missing" jsonb NOT NULL,
  "diff" jsonb,
  "review_status" varchar(16) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "contract_spec_versions_key" UNIQUE ("venue", "contract_id", "version")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contract_spec_versions_at" ON "contract_spec_versions" ("venue", "contract_id", "valid_from");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contract_spec_versions_review" ON "contract_spec_versions" ("review_status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "contract_settlements" (
  "venue" varchar(32) NOT NULL,
  "contract_id" varchar(128) NOT NULL,
  "canonical_game_id" varchar(32),
  "settled_at" timestamp (3) with time zone NOT NULL,
  "observed_at" timestamp (3) with time zone NOT NULL,
  "actual_payout" numeric(6, 4) NOT NULL,
  "predicted_payout" varchar(16),
  "predicted_reason" text NOT NULL,
  "delay_hours" numeric(10, 2) NOT NULL,
  "judged_for_time" boolean NOT NULL,
  "flags" jsonb NOT NULL,
  "statuses" jsonb NOT NULL,
  "spec_version" integer,
  "acknowledged_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("venue", "contract_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contract_settlements_at" ON "contract_settlements" ("venue", "settled_at");
