-- Task 006 — live forecast recording for calibration (owner brief,
-- 2026-11-17). Forecasts are written before kickoff and never changed;
-- outcomes are insert-only. Kept apart from every backtest table.
--
-- Idempotent (IF NOT EXISTS / DROP TRIGGER IF EXISTS) per the 0009
-- convention. Same append-only mechanism as forecasts (0033).

CREATE TABLE IF NOT EXISTS "live_model_forecasts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"model" varchar(64) NOT NULL,
	"model_version" varchar(64) NOT NULL,
	"game_id" varchar(32) NOT NULL,
	"season" integer NOT NULL,
	"decision" varchar(16) NOT NULL,
	"p_home_win" double precision NOT NULL,
	"kickoff_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"inputs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "live_model_forecasts_p_check" CHECK ("p_home_win" >= 0 AND "p_home_win" <= 1),
	CONSTRAINT "live_model_forecasts_decision_check" CHECK ("decision" IN ('report', 'inactives')),
	CONSTRAINT "live_model_forecasts_before_kickoff" CHECK ("recorded_at" < "kickoff_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "live_model_forecasts_key" ON "live_model_forecasts" USING btree ("model","model_version","game_id","decision");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_model_forecasts_game_idx" ON "live_model_forecasts" USING btree ("game_id");
--> statement-breakpoint

-- recorded_at is the database's clock, whatever the client sends: a
-- forecast cannot be backdated, and one at or after kickoff is refused.
CREATE OR REPLACE FUNCTION mantua_stamp_live_forecast() RETURNS trigger AS $$
BEGIN
  NEW.recorded_at := now();
  IF NEW.recorded_at >= NEW.kickoff_at THEN
    RAISE EXCEPTION 'live_model_forecasts: % for % recorded at or after kickoff refused', NEW.model, NEW.game_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS live_model_forecasts_stamp ON "live_model_forecasts";
--> statement-breakpoint
CREATE TRIGGER live_model_forecasts_stamp
  BEFORE INSERT ON "live_model_forecasts"
  FOR EACH ROW EXECUTE FUNCTION mantua_stamp_live_forecast();
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "live_model_outcomes" (
	"game_id" varchar(32) PRIMARY KEY NOT NULL,
	"season" integer NOT NULL,
	"kickoff_at" timestamp with time zone NOT NULL,
	"home_score" integer NOT NULL,
	"away_score" integer NOT NULL,
	"home_won" smallint,
	"closing_home_prob" double precision,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_model_outcomes_home_won_check" CHECK ("home_won" IS NULL OR "home_won" IN (0, 1))
);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION mantua_refuse_live_calibration_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (live calibration): % refused', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS live_model_forecasts_immutable ON "live_model_forecasts";
--> statement-breakpoint
CREATE TRIGGER live_model_forecasts_immutable
  BEFORE UPDATE OR DELETE ON "live_model_forecasts"
  FOR EACH ROW EXECUTE FUNCTION mantua_refuse_live_calibration_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS live_model_outcomes_immutable ON "live_model_outcomes";
--> statement-breakpoint
CREATE TRIGGER live_model_outcomes_immutable
  BEFORE UPDATE OR DELETE ON "live_model_outcomes"
  FOR EACH ROW EXECUTE FUNCTION mantua_refuse_live_calibration_mutation();
--> statement-breakpoint

-- Row triggers do not fire on TRUNCATE; refuse it at statement level.
DROP TRIGGER IF EXISTS live_model_forecasts_no_truncate ON "live_model_forecasts";
--> statement-breakpoint
CREATE TRIGGER live_model_forecasts_no_truncate
  BEFORE TRUNCATE ON "live_model_forecasts"
  FOR EACH STATEMENT EXECUTE FUNCTION mantua_refuse_live_calibration_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS live_model_outcomes_no_truncate ON "live_model_outcomes";
--> statement-breakpoint
CREATE TRIGGER live_model_outcomes_no_truncate
  BEFORE TRUNCATE ON "live_model_outcomes"
  FOR EACH STATEMENT EXECUTE FUNCTION mantua_refuse_live_calibration_mutation();
