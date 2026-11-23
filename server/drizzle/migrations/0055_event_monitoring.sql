-- Task 031: event monitoring. Runs, events (by id and version), routing
-- actions with their outcomes, alerts and their deliveries, per-user alert
-- settings (versions), preview invalidations and information-timing
-- flags. All insert-only.
CREATE TABLE IF NOT EXISTS "monitor_runs" (
  "id" varchar(40) PRIMARY KEY,
  "started_at" timestamp (3) with time zone NOT NULL,
  "finished_at" timestamp (3) with time zone NOT NULL,
  "since" timestamp (3) with time zone NOT NULL,
  "until" timestamp (3) with time zone NOT NULL,
  "settings_version" integer NOT NULL,
  "counts" jsonb NOT NULL,
  "latency" jsonb NOT NULL,
  "status" varchar(12) NOT NULL,
  "detail" text NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "monitor_runs_until" ON "monitor_runs" ("until");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "monitor_events" (
  "id" serial PRIMARY KEY,
  "event_id" varchar(20) NOT NULL,
  "version" integer NOT NULL,
  "key" text NOT NULL,
  "run_id" varchar(40) NOT NULL,
  "type" varchar(20) NOT NULL,
  "severity" varchar(8) NOT NULL,
  "severity_rule" varchar(40) NOT NULL,
  "entities" jsonb NOT NULL,
  "event_at" timestamp (3) with time zone NOT NULL,
  "published_at" timestamp (3) with time zone NOT NULL,
  "detected_at" timestamp (3) with time zone NOT NULL,
  "signals" jsonb NOT NULL,
  "reaction" jsonb NOT NULL,
  "summary" text NOT NULL,
  "settings_version" integer NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "monitor_events_type" CHECK ("type" IN ('injury_status', 'lineup', 'market_move', 'unexplained_move', 'venue_issue')),
  CONSTRAINT "monitor_events_severity" CHECK ("severity" IN ('high', 'medium', 'low'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "monitor_events_version" ON "monitor_events" ("event_id", "version");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "monitor_events_entities" ON "monitor_events" USING gin ("entities");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "monitor_events_event_at" ON "monitor_events" ("event_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "monitor_actions" (
  "id" serial PRIMARY KEY,
  "run_id" varchar(40) NOT NULL,
  "event_id" varchar(20) NOT NULL,
  "event_version" integer NOT NULL,
  "kind" varchar(20) NOT NULL,
  "game_id" varchar(32) NOT NULL,
  "target" varchar(128) NOT NULL,
  "side" varchar(4),
  "detail" text NOT NULL,
  "outcome" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "monitor_actions_kind" CHECK ("kind" IN ('reassess_call', 'fire_wait', 'invalidate_preview', 'check_thesis', 'position_alert', 'timing_flag'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "monitor_actions_event" ON "monitor_actions" ("event_id", "id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "monitor_alerts" (
  "id" serial PRIMARY KEY,
  "run_id" varchar(40) NOT NULL,
  "user_id" varchar(64) NOT NULL,
  "priority" varchar(8) NOT NULL,
  "game_ids" jsonb NOT NULL,
  "event_ids" jsonb NOT NULL,
  "title" text NOT NULL,
  "happened" jsonb NOT NULL,
  "affects" jsonb NOT NULL,
  "mantua_did" jsonb NOT NULL,
  "link" text NOT NULL,
  "mode" varchar(8) NOT NULL,
  "created_at" timestamp (3) with time zone NOT NULL,
  "deliver_after" timestamp (3) with time zone NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "monitor_alerts_user" ON "monitor_alerts" ("user_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "monitor_alert_deliveries" (
  "id" serial PRIMARY KEY,
  "alert_id" integer NOT NULL REFERENCES "monitor_alerts" ("id"),
  "channel" varchar(8) NOT NULL,
  "at" timestamp (3) with time zone NOT NULL,
  "outcome" varchar(24) NOT NULL,
  "detail" text NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "monitor_alert_deliveries_once" ON "monitor_alert_deliveries" ("alert_id", "channel");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "event_alert_settings" (
  "id" serial PRIMARY KEY,
  "user_id" varchar(64) NOT NULL,
  "version" integer NOT NULL,
  "settings" jsonb NOT NULL,
  "created_at" timestamp (3) with time zone NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "event_alert_settings_version" ON "event_alert_settings" ("user_id", "version");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "preview_event_invalidations" (
  "id" serial PRIMARY KEY,
  "preview_id" varchar(40) NOT NULL,
  "event_id" varchar(20) NOT NULL,
  "event_version" integer NOT NULL,
  "at" timestamp (3) with time zone NOT NULL,
  "reason" text NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "preview_event_invalidations_preview" ON "preview_event_invalidations" ("preview_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "event_timing_flags" (
  "id" serial PRIMARY KEY,
  "game_id" varchar(32) NOT NULL,
  "event_id" varchar(20) NOT NULL,
  "at" timestamp (3) with time zone NOT NULL,
  "move_points" numeric(8, 4),
  "explained" boolean NOT NULL,
  "detail" text NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_timing_flags_game" ON "event_timing_flags" ("game_id", "at");
--> statement-breakpoint
DROP TRIGGER IF EXISTS "monitor_runs_no_change" ON "monitor_runs";
--> statement-breakpoint
CREATE TRIGGER "monitor_runs_no_change" BEFORE UPDATE OR DELETE ON "monitor_runs" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "monitor_events_no_change" ON "monitor_events";
--> statement-breakpoint
CREATE TRIGGER "monitor_events_no_change" BEFORE UPDATE OR DELETE ON "monitor_events" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "monitor_actions_no_change" ON "monitor_actions";
--> statement-breakpoint
CREATE TRIGGER "monitor_actions_no_change" BEFORE UPDATE OR DELETE ON "monitor_actions" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "monitor_alerts_no_change" ON "monitor_alerts";
--> statement-breakpoint
CREATE TRIGGER "monitor_alerts_no_change" BEFORE UPDATE OR DELETE ON "monitor_alerts" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "monitor_alert_deliveries_no_change" ON "monitor_alert_deliveries";
--> statement-breakpoint
CREATE TRIGGER "monitor_alert_deliveries_no_change" BEFORE UPDATE OR DELETE ON "monitor_alert_deliveries" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "event_alert_settings_no_change" ON "event_alert_settings";
--> statement-breakpoint
CREATE TRIGGER "event_alert_settings_no_change" BEFORE UPDATE OR DELETE ON "event_alert_settings" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "preview_event_invalidations_no_change" ON "preview_event_invalidations";
--> statement-breakpoint
CREATE TRIGGER "preview_event_invalidations_no_change" BEFORE UPDATE OR DELETE ON "preview_event_invalidations" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "event_timing_flags_no_change" ON "event_timing_flags";
--> statement-breakpoint
CREATE TRIGGER "event_timing_flags_no_change" BEFORE UPDATE OR DELETE ON "event_timing_flags" FOR EACH ROW EXECUTE FUNCTION portfolio_ledger_immutable();
