-- A7, EXEC-05: the order log of the execution SIMULATOR. Every row is one event
-- about a SIMULATED order at a SIMULATED venue. No row is a real order, a real
-- fill or real money, and nothing in the app writes here yet.
--
--  - One log per `run_id`: events 1, 2, 3, … with no gap. The primary key lets
--    one writer have each place; the insert trigger refuses a place whose
--    predecessor is not there.
--  - One intent per idempotency key and one baseline per venue in a run.
--  - Append-only: UPDATE (so also ON CONFLICT DO UPDATE and MERGE), DELETE and
--    TRUNCATE are refused, as in 0086 and 0091. This stops a bug or an injected
--    query running as the app role, not the table's owner, who can drop a trigger.
--  - The checks refuse a row that is not one of the known events. The store
--    (`order-log-db.ts`) checks every field again on every write and read. A
--    new kind of event needs a migration.
--
-- In `event`, a whole number of money or contracts is {"$n": "123"}, text a
-- jsonb string cannot hold is {"$s": "<JSON text>"}, and holdings are
-- {"$m": [[contract, amount], …]}. Idempotent per the 0009 convention.
CREATE TABLE IF NOT EXISTS "simulated_order_events" (
  "run_id" varchar(100) NOT NULL,
  "seq" integer NOT NULL,
  "writer" uuid NOT NULL,
  "write_no" integer NOT NULL,
  "event" jsonb NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  CONSTRAINT "simulated_order_events_pk" PRIMARY KEY ("run_id", "seq"),
  CONSTRAINT "simulated_order_events_run" CHECK (run_id ~ '^[A-Za-z0-9][A-Za-z0-9:_.-]*$'),
  CONSTRAINT "simulated_order_events_place" CHECK (seq >= 1 AND write_no >= 1),
  CONSTRAINT "simulated_order_events_at" CHECK (
    coalesce(jsonb_typeof(event->'at') = 'number' AND (event->>'at')::numeric >= 0, false)
  ),
  CONSTRAINT "simulated_order_events_shape" CHECK (
    coalesce(CASE event->>'type'
      WHEN 'baseline' THEN event ?& ARRAY['venueId','cashMicro','positions','cursor']
        AND event - ARRAY['type','at','venueId','cashMicro','positions','cursor'] = '{}'::jsonb
        AND (event->'cashMicro'->>'$n') ~ '^[0-9]+$'
        AND jsonb_typeof(event->'positions'->'$m') = 'array'
      WHEN 'intent' THEN event ?& ARRAY['key','intent']
        AND event - ARRAY['type','at','key','intent'] = '{}'::jsonb
        AND jsonb_typeof(event->'intent') = 'object'
        AND event->'intent'->'key' = event->'key'
        AND event->'key' <> '""'::jsonb
        AND event->'key' <> 'null'::jsonb
      WHEN 'blocked' THEN event ?& ARRAY['key','reason']
        AND event - ARRAY['type','at','key','reason'] = '{}'::jsonb
      WHEN 'attempt' THEN event ?& ARRAY['key','attempt']
        AND event - ARRAY['type','at','key','attempt'] = '{}'::jsonb
        AND jsonb_typeof(event->'attempt') = 'number'
        AND (event->>'attempt')::numeric >= 1
        AND event->'key' <> '""'::jsonb
        AND event->'key' <> 'null'::jsonb
      WHEN 'not_sent' THEN event ?& ARRAY['key']
        AND event - ARRAY['type','at','key'] = '{}'::jsonb
        AND event->'key' <> '""'::jsonb
        AND event->'key' <> 'null'::jsonb
      WHEN 'timed_out' THEN event ?& ARRAY['key']
        AND event - ARRAY['type','at','key'] = '{}'::jsonb
        AND event->'key' <> '""'::jsonb
        AND event->'key' <> 'null'::jsonb
      WHEN 'absent' THEN event ?& ARRAY['key']
        AND event - ARRAY['type','at','key'] = '{}'::jsonb
        AND event->'key' <> '""'::jsonb
        AND event->'key' <> 'null'::jsonb
      WHEN 'abandoned' THEN event ?& ARRAY['key','reason']
        AND event - ARRAY['type','at','key','reason'] = '{}'::jsonb
        AND event->'key' <> '""'::jsonb
        AND event->'key' <> 'null'::jsonb
      WHEN 'acked' THEN event ?& ARRAY['key','venueOrderId']
        AND event - ARRAY['type','at','key','venueOrderId'] = '{}'::jsonb
        AND event->'key' <> '""'::jsonb
        AND event->'key' <> 'null'::jsonb
      WHEN 'venue_state' THEN event ?& ARRAY['key','status','venueFilledQty','rejectReason','confirmed']
        AND event - ARRAY['type','at','key','status','venueFilledQty','rejectReason','confirmed'] = '{}'::jsonb
        AND (event->'venueFilledQty'->>'$n') ~ '^[0-9]+$'
        AND event->>'status' IN ('open','filled','cancelled','rejected')
        AND jsonb_typeof(event->'confirmed') = 'boolean'
        AND event->'key' <> '""'::jsonb
        AND event->'key' <> 'null'::jsonb
      WHEN 'cancel_requested' THEN event ?& ARRAY['key']
        AND event - ARRAY['type','at','key'] = '{}'::jsonb
        AND event->'key' <> '""'::jsonb
        AND event->'key' <> 'null'::jsonb
      WHEN 'fill' THEN event ?& ARRAY['venueId','key','fill']
        AND event - ARRAY['type','at','venueId','key','fill'] = '{}'::jsonb
        AND jsonb_typeof(event->'fill') = 'object'
        AND event->'key' <> '""'::jsonb
      WHEN 'cursor' THEN event ?& ARRAY['venueId','seq']
        AND event - ARRAY['type','at','venueId','seq'] = '{}'::jsonb
        AND jsonb_typeof(event->'seq') = 'number'
      WHEN 'stop' THEN event ?& ARRAY['reason']
        AND event - ARRAY['type','at','reason'] = '{}'::jsonb
      WHEN 'written_off' THEN event ?& ARRAY['key','reason','operator','unreadQty']
        AND event - ARRAY['type','at','key','reason','operator','unreadQty'] = '{}'::jsonb
        AND (event->'unreadQty'->>'$n') ~ '^[0-9]+$'
        AND length(event->>'reason') BETWEEN 1 AND 500
        AND length(event->>'operator') BETWEEN 1 AND 100
        AND event->'key' <> '""'::jsonb
        AND event->'key' <> 'null'::jsonb
      ELSE false
    END, false)
  )
);
--> statement-breakpoint
COMMENT ON TABLE "simulated_order_events" IS
  'SIMULATION ONLY: append-only event log of simulated orders at simulated venues (EXEC-05). Not real orders, fills or money.';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "simulated_order_events_intent_uq"
  ON "simulated_order_events" ("run_id", (event->'key')) WHERE event->>'type' = 'intent';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "simulated_order_events_baseline_uq"
  ON "simulated_order_events" ("run_id", (event->'venueId')) WHERE event->>'type' = 'baseline';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mantua_guard_simulated_order_events() RETURNS trigger AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'simulated_order_events is append-only: % refused', TG_OP
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.seq > 1 AND NOT EXISTS (
    SELECT 1 FROM simulated_order_events WHERE run_id = NEW.run_id AND seq = NEW.seq - 1
  ) THEN
    RAISE EXCEPTION 'simulated_order_events: event % of run % has no predecessor', NEW.seq, NEW.run_id
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "simulated_order_events_guard" ON "simulated_order_events";
--> statement-breakpoint
CREATE TRIGGER "simulated_order_events_guard" BEFORE INSERT OR UPDATE OR DELETE ON "simulated_order_events"
  FOR EACH ROW EXECUTE FUNCTION mantua_guard_simulated_order_events();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "simulated_order_events_no_truncate" ON "simulated_order_events";
--> statement-breakpoint
CREATE TRIGGER "simulated_order_events_no_truncate" BEFORE TRUNCATE ON "simulated_order_events"
  FOR EACH STATEMENT EXECUTE FUNCTION mantua_guard_simulated_order_events();
