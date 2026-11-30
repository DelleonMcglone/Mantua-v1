-- The current forecast of a production model whose number is computed by
-- the batch job (owner, 2026-11-30: build the quarterback-aware model so
-- it can be served). One row per (model, version, game), replaced on each
-- refresh. A cache of what the model says now, NOT the scoring record:
-- scored forecasts stay in live_model_forecasts (0040), insert-only.
--
-- Idempotent (IF NOT EXISTS / DROP TRIGGER IF EXISTS) per the 0009 convention.

CREATE TABLE IF NOT EXISTS "model_serving_forecasts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"model" varchar(64) NOT NULL,
	"model_version" varchar(64) NOT NULL,
	"game_id" varchar(32) NOT NULL,
	"provider_event_id" varchar(128) NOT NULL,
	"season" integer NOT NULL,
	"decision" varchar(16) NOT NULL,
	"p_home_win" double precision NOT NULL,
	"kickoff_at" timestamp with time zone NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"inputs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "model_serving_forecasts_p_check" CHECK ("p_home_win" > 0 AND "p_home_win" < 1),
	CONSTRAINT "model_serving_forecasts_decision_check" CHECK ("decision" IN ('report', 'inactives'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "model_serving_forecasts_key" ON "model_serving_forecasts" USING btree ("model","model_version","game_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_serving_forecasts_event_idx" ON "model_serving_forecasts" USING btree ("provider_event_id");
--> statement-breakpoint

-- computed_at is the database's clock on every insert and update, so a
-- stale forecast cannot be passed off as fresh, and a forecast is never
-- written for a game that has kicked off.
CREATE OR REPLACE FUNCTION mantua_stamp_serving_forecast() RETURNS trigger AS $$
BEGIN
  NEW.computed_at := now();
  IF NEW.computed_at >= NEW.kickoff_at THEN
    RAISE EXCEPTION 'model_serving_forecasts: % for % computed at or after kickoff refused', NEW.model, NEW.game_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS model_serving_forecasts_stamp ON "model_serving_forecasts";
--> statement-breakpoint
CREATE TRIGGER model_serving_forecasts_stamp
  BEFORE INSERT OR UPDATE ON "model_serving_forecasts"
  FOR EACH ROW EXECUTE FUNCTION mantua_stamp_serving_forecast();
