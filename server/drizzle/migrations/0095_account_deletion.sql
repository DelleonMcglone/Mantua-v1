-- D-191 item 6: user data deletion. One row per request. `privy_user_id` and
-- `wallets` are held only while a deletion runs and are cleared when it ends.
-- The account row in `users` stays as an anonymous placeholder, so financial
-- records keep a valid parent and no append-only guard has to be loosened.
CREATE TABLE IF NOT EXISTS "account_deletion_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE restrict,
  "status" varchar(12) DEFAULT 'scheduled' NOT NULL,
  "requested_at" timestamp with time zone DEFAULT now() NOT NULL,
  "execute_after" timestamp with time zone NOT NULL,
  "blockers" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "checked_at" timestamp with time zone,
  "privy_user_id" varchar(128),
  "wallets" jsonb,
  "login_deleted_at" timestamp with time zone,
  "finished_at" timestamp with time zone,
  "counts" jsonb,
  "attempts" integer DEFAULT 0 NOT NULL,
  "last_error" varchar(200),
  CONSTRAINT "account_deletion_status" CHECK (status IN ('scheduled', 'running', 'done', 'cancelled')),
  CONSTRAINT "account_deletion_finished" CHECK ((status IN ('done', 'cancelled')) = (finished_at IS NOT NULL)),
  CONSTRAINT "account_deletion_no_identity_left" CHECK (status = 'running' OR (privy_user_id IS NULL AND wallets IS NULL)),
  CONSTRAINT "account_deletion_login_first" CHECK (status <> 'done' OR login_deleted_at IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "account_deletion_one_open" ON "account_deletion_requests" ("user_id") WHERE status IN ('scheduled', 'running');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "account_deletion_due" ON "account_deletion_requests" ("status", "execute_after");
--> statement-breakpoint
-- A user's own alerts and alert settings are personal, and refuse every
-- delete (0055). They get their own guard: still no update, and a delete only
-- for the one user the current transaction says it is erasing. The shared
-- guard on the ledger and every other record is not touched.
CREATE OR REPLACE FUNCTION mantua_guard_user_alerts() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.user_id <> 'operator'
     AND OLD.user_id = current_setting('mantua.erasing_user', true) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is insert-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "monitor_alerts_no_change" ON "monitor_alerts";
--> statement-breakpoint
CREATE TRIGGER "monitor_alerts_no_change" BEFORE UPDATE OR DELETE ON "monitor_alerts" FOR EACH ROW EXECUTE FUNCTION mantua_guard_user_alerts();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "event_alert_settings_no_change" ON "event_alert_settings";
--> statement-breakpoint
CREATE TRIGGER "event_alert_settings_no_change" BEFORE UPDATE OR DELETE ON "event_alert_settings" FOR EACH ROW EXECUTE FUNCTION mantua_guard_user_alerts();
--> statement-breakpoint
-- An alert's deliveries go with it, under the same rule.
CREATE OR REPLACE FUNCTION mantua_guard_user_alert_deliveries() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM monitor_alerts a WHERE a.id = OLD.alert_id AND a.user_id <> 'operator'
      AND a.user_id = current_setting('mantua.erasing_user', true)
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is insert-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "monitor_alert_deliveries_no_change" ON "monitor_alert_deliveries";
--> statement-breakpoint
CREATE TRIGGER "monitor_alert_deliveries_no_change" BEFORE UPDATE OR DELETE ON "monitor_alert_deliveries" FOR EACH ROW EXECUTE FUNCTION mantua_guard_user_alert_deliveries();
--> statement-breakpoint
-- Settlement and game alerts still walk the trades an erased account leaves
-- behind, and would write it new activity and notifications. A row for an
-- erased account is dropped, whichever job writes it.
CREATE OR REPLACE FUNCTION mantua_skip_erased_user() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM users u WHERE u.privy_user_id = 'erased:' || NEW.user_id::text) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "activity_skip_erased" ON "activity";
--> statement-breakpoint
CREATE TRIGGER "activity_skip_erased" BEFORE INSERT ON "activity" FOR EACH ROW EXECUTE FUNCTION mantua_skip_erased_user();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "notifications_skip_erased" ON "notifications";
--> statement-breakpoint
CREATE TRIGGER "notifications_skip_erased" BEFORE INSERT ON "notifications" FOR EACH ROW EXECUTE FUNCTION mantua_skip_erased_user();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "push_deliveries_skip_erased" ON "push_deliveries";
--> statement-breakpoint
CREATE TRIGGER "push_deliveries_skip_erased" BEFORE INSERT ON "push_deliveries" FOR EACH ROW EXECUTE FUNCTION mantua_skip_erased_user();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "monitor_alerts_skip_erased" ON "monitor_alerts";
--> statement-breakpoint
CREATE TRIGGER "monitor_alerts_skip_erased" BEFORE INSERT ON "monitor_alerts" FOR EACH ROW EXECUTE FUNCTION mantua_skip_erased_user();
