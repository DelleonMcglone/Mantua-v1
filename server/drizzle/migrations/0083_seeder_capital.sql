-- D-189: seeder capital engine. Commitments of the seeder's USDC (reserved
-- before any transaction), per-pass balance snapshots, the emergency pause,
-- and markets.funded_at (buys are refused until the seed is confirmed).
-- Additive only; no existing row changes. Idempotent per the 0009 convention.
CREATE TABLE IF NOT EXISTS "seeder_capital_commitments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "chain_id" integer NOT NULL,
  "market_id" varchar(66) NOT NULL,
  "kind" varchar(16) NOT NULL,
  "status" varchar(16) NOT NULL,
  "run_id" varchar(64) NOT NULL,
  "league_id" varchar(32),
  "pool_id" varchar(66),
  "reserved_raw" numeric(38, 0) NOT NULL,
  "spent_raw" numeric(38, 0),
  "returned_raw" numeric(38, 0),
  "gas_cost_wei" numeric(38, 0),
  "tx_hashes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "error" text,
  "reserved_at" timestamp with time zone DEFAULT now() NOT NULL,
  "committed_at" timestamp with time zone,
  "reclaimed_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "seeder_capital_live_seed_uq" ON "seeder_capital_commitments" ("chain_id", "market_id")
  WHERE kind = 'seed' AND status IN ('reserved','committed','unverified');
CREATE INDEX IF NOT EXISTS "seeder_capital_status_idx" ON "seeder_capital_commitments" ("chain_id", "status");
CREATE INDEX IF NOT EXISTS "seeder_capital_reserved_at_idx" ON "seeder_capital_commitments" ("chain_id", "reserved_at");

CREATE TABLE IF NOT EXISTS "seeder_capital_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "chain_id" integer NOT NULL,
  "taken_at" timestamp with time zone DEFAULT now() NOT NULL,
  "balance_raw" numeric(38, 0),
  "reserved_raw" numeric(38, 0) NOT NULL,
  "exposure_raw" numeric(38, 0) NOT NULL,
  "active_markets" integer NOT NULL,
  "deployed_today_raw" numeric(38, 0) NOT NULL,
  "unexplained_raw" numeric(38, 0),
  "blocked" varchar(32),
  "detail" jsonb
);
CREATE INDEX IF NOT EXISTS "seeder_capital_snapshots_chain_idx" ON "seeder_capital_snapshots" ("chain_id", "taken_at");

CREATE TABLE IF NOT EXISTS "seeder_capital_controls" (
  "chain_id" integer PRIMARY KEY NOT NULL,
  "paused" boolean DEFAULT false NOT NULL,
  "reason" text,
  "set_by" varchar(64),
  "set_at" timestamp with time zone DEFAULT now() NOT NULL,
  "gas_station_cooldown_until" timestamp with time zone
);

ALTER TABLE "markets" ADD COLUMN IF NOT EXISTS "funded_at" timestamp with time zone;
