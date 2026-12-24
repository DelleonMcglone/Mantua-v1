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
--  - The checks refuse a row that is not one of the known events with every
--    field of the right kind and size. The store (`order-log-db.ts`) checks
--    each field again on every write and read. A new kind of event needs a
--    migration. A row that passes here and is refused there makes its run
--    unusable for good, since no row can be taken back. What is left of that:
--    text wrapped as `$s` that is not valid JSON inside; a key, reason or
--    operator within its length here but beyond it in UTF-16 units, as emoji
--    count twice there; and a reason or operator with a rare invisible or
--    unassigned character. The store itself writes none of these.
--  - `recorded_at` is set by the database, whatever an INSERT says: the one
--    clock that all writers of a log share.
--
-- In `event`, a whole number of money or contracts is {"$n": "123"}, text a
-- jsonb string cannot hold is {"$s": "<JSON text>"}, and holdings are
-- {"$m": [[contract, amount], …]}. The checks compare the text form, which
-- jsonb always writes the same way. Idempotent per the 0009 convention.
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
    coalesce(jsonb_typeof(event->'at') = 'number' AND (event->>'at')::numeric BETWEEN 0 AND 1.7976931348623157e308, false)
  ),
  CONSTRAINT "simulated_order_events_shape" CHECK (
    coalesce(CASE event->>'type'
      WHEN 'baseline' THEN event ?& ARRAY['venueId','cashMicro','positions','cursor']
        AND event - ARRAY['type','at','venueId','cashMicro','positions','cursor'] = '{}'::jsonb
        AND (event->'cashMicro')::text ~ '^\{"\$n": "(0|[1-9][0-9]*)"\}$'
        AND (event->'positions')::text ~ '^\{"\$m": \[(\[("([^"\\]|\\.)+"|\{"\$s": "\\"([^"\\]|\\.)+\\""\}), \{"\$n": "(0|[1-9][0-9]*)"\}\](, \[("([^"\\]|\\.)+"|\{"\$s": "\\"([^"\\]|\\.)+\\""\}), \{"\$n": "(0|[1-9][0-9]*)"\}\])*)?\]\}$'
        AND jsonb_typeof(event->'cursor') = 'number' AND (event->>'cursor')::numeric BETWEEN 0 AND 9007199254740991
        AND (event->>'cursor')::numeric % 1 = 0
        AND (event->'venueId')::text ~ '^("[^"]|\{"\$s": "\\"([^"\\]|\\.)+\\""\}$)'
      WHEN 'intent' THEN event ?& ARRAY['key','intent']
        AND event - ARRAY['type','at','key','intent'] = '{}'::jsonb
        AND event->'intent' ?& ARRAY['key','venueId','contractId','side','qty','limitPriceMicro','tif','validUntil','userEligible']
        AND (event->'intent') - ARRAY['key','venueId','contractId','side','qty','limitPriceMicro','tif','validUntil','userEligible'] = '{}'::jsonb
        AND event->'intent'->'key' = event->'key'
        AND (event->'intent'->'venueId')::text ~ '^("[^"]|\{"\$s": "\\"([^"\\]|\\.)+\\""\}$)'
        AND (event->'intent'->'contractId')::text ~ '^("[^"]|\{"\$s": "\\"([^"\\]|\\.)+\\""\}$)'
        AND event->'intent'->>'side' IN ('buy','sell') AND event->'intent'->>'tif' IN ('IOC','GTC')
        AND (event->'intent'->'qty')::text ~ '^\{"\$n": "([1-9][0-9]{0,8}|1000000000)"\}$'
        AND (event->'intent'->'limitPriceMicro')::text ~ '^\{"\$n": "([1-9][0-9]{0,5})"\}$'
        AND jsonb_typeof(event->'intent'->'validUntil') = 'number'
        AND (event->'intent'->>'validUntil')::numeric BETWEEN -1.7976931348623157e308 AND 1.7976931348623157e308
        AND (event->'intent'->'userEligible')::text IN ('true','false','null','{"$u": true}')
        AND jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200
      WHEN 'blocked' THEN event ?& ARRAY['key','reason']
        AND event - ARRAY['type','at','key','reason'] = '{}'::jsonb
        AND (event->'key')::text ~ '^("|\{"\$s": "\\"([^"\\]|\\.)*\\""\}$)'
        AND (event->'reason')::text ~ '^("|\{"\$s": "\\"([^"\\]|\\.)*\\""\}$)'
      WHEN 'attempt' THEN event ?& ARRAY['key','attempt','windowMs']
        AND event - ARRAY['type','at','key','attempt','windowMs'] = '{}'::jsonb
        AND jsonb_typeof(event->'attempt') = 'number'
        AND (event->>'attempt')::numeric BETWEEN 1 AND 9007199254740991 AND (event->>'attempt')::numeric % 1 = 0
        AND jsonb_typeof(event->'windowMs') = 'number'
        AND (event->>'windowMs')::numeric BETWEEN 1 AND 9007199254740991 AND (event->>'windowMs')::numeric % 1 = 0
        AND jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200
      WHEN 'not_sent' THEN event ?& ARRAY['key']
        AND event - ARRAY['type','at','key'] = '{}'::jsonb
        AND jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200
      WHEN 'timed_out' THEN event ?& ARRAY['key']
        AND event - ARRAY['type','at','key'] = '{}'::jsonb
        AND jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200
      WHEN 'absent' THEN event ?& ARRAY['key']
        AND event - ARRAY['type','at','key'] = '{}'::jsonb
        AND jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200
      WHEN 'abandoned' THEN event ?& ARRAY['key','reason']
        AND event - ARRAY['type','at','key','reason'] = '{}'::jsonb
        AND (event->'reason')::text ~ '^("|\{"\$s": "\\"([^"\\]|\\.)*\\""\}$)'
        AND jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200
      WHEN 'acked' THEN event ?& ARRAY['key','venueOrderId']
        AND event - ARRAY['type','at','key','venueOrderId'] = '{}'::jsonb
        AND (event->'venueOrderId')::text ~ '^("[^"]|\{"\$s": "\\"([^"\\]|\\.)+\\""\}$)'
        AND jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200
      WHEN 'venue_state' THEN event ?& ARRAY['key','status','venueFilledQty','rejectReason','confirmed']
        AND event - ARRAY['type','at','key','status','venueFilledQty','rejectReason','confirmed'] = '{}'::jsonb
        AND (event->'venueFilledQty')::text ~ '^\{"\$n": "(0|[1-9][0-9]*)"\}$'
        AND (event->'rejectReason')::text ~ '^(null$|"|\{"\$s": "\\"([^"\\]|\\.)*\\""\}$)'
        AND event->>'status' IN ('open','filled','cancelled','rejected')
        AND jsonb_typeof(event->'confirmed') = 'boolean'
        AND jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200
      WHEN 'cancel_requested' THEN event ?& ARRAY['key']
        AND event - ARRAY['type','at','key'] = '{}'::jsonb
        AND jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200
      WHEN 'fill' THEN event ?& ARRAY['venueId','key','fill']
        AND event - ARRAY['type','at','venueId','key','fill'] = '{}'::jsonb
        AND event->'fill' ?& ARRAY['fillId','venueOrderId','clientOrderId','contractId','side','qty','priceMicro','feeMicro','liquidity','at']
        AND (event->'fill') - ARRAY['fillId','venueOrderId','clientOrderId','contractId','side','qty','priceMicro','feeMicro','liquidity','at'] = '{}'::jsonb
        AND (event->'venueId')::text ~ '^("[^"]|\{"\$s": "\\"([^"\\]|\\.)+\\""\}$)'
        AND (event->'fill'->'fillId')::text ~ '^("[^"]|\{"\$s": "\\"([^"\\]|\\.)+\\""\}$)'
        AND (event->'fill'->'venueOrderId')::text ~ '^("[^"]|\{"\$s": "\\"([^"\\]|\\.)+\\""\}$)'
        AND (event->'fill'->'clientOrderId')::text ~ '^("|\{"\$s": "\\"([^"\\]|\\.)*\\""\}$)'
        AND (event->'fill'->'contractId')::text ~ '^("[^"]|\{"\$s": "\\"([^"\\]|\\.)+\\""\}$)'
        AND event->'fill'->>'side' IN ('buy','sell') AND event->'fill'->>'liquidity' IN ('taker','maker')
        AND (event->'fill'->'qty')::text ~ '^\{"\$n": "([1-9][0-9]{0,8}|1000000000)"\}$'
        AND (event->'fill'->'priceMicro')::text ~ '^\{"\$n": "([1-9][0-9]{0,5})"\}$'
        AND (event->'fill'->'feeMicro')::text ~ '^\{"\$n": "(0|[1-9][0-9]*)"\}$'
        AND jsonb_typeof(event->'fill'->'at') = 'number' AND (event->'fill'->>'at')::numeric BETWEEN 0 AND 1.7976931348623157e308
        AND (event->'key' = 'null'::jsonb
          OR (jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200))
      WHEN 'cursor' THEN event ?& ARRAY['venueId','seq']
        AND event - ARRAY['type','at','venueId','seq'] = '{}'::jsonb
        AND (event->'venueId')::text ~ '^("[^"]|\{"\$s": "\\"([^"\\]|\\.)+\\""\}$)'
        AND jsonb_typeof(event->'seq') = 'number'
        AND (event->>'seq')::numeric BETWEEN 0 AND 9007199254740991 AND (event->>'seq')::numeric % 1 = 0
      WHEN 'stop' THEN event ?& ARRAY['reason']
        AND event - ARRAY['type','at','reason'] = '{}'::jsonb
        AND (event->'reason')::text ~ '^("|\{"\$s": "\\"([^"\\]|\\.)*\\""\}$)'
      WHEN 'written_off' THEN event ?& ARRAY['key','reason','operator','unreadQty']
        AND event - ARRAY['type','at','key','reason','operator','unreadQty'] = '{}'::jsonb
        AND (event->'unreadQty')::text ~ '^\{"\$n": "([0-9]|[1-9][0-9]{1,8}|1000000000)"\}$'
        AND jsonb_typeof(event->'reason') = 'string' AND length(event->>'reason') BETWEEN 1 AND 500
        AND jsonb_typeof(event->'operator') = 'string' AND length(event->>'operator') BETWEEN 1 AND 100
        AND event->>'reason' ~ '[^\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' AND event->>'operator' ~ '[^\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'
        AND event->>'reason' !~ '[\u0001-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ue000-\uf8ff\ufeff]'
        AND event->>'operator' !~ '[\u0001-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ue000-\uf8ff\ufeff]'
        AND jsonb_typeof(event->'key') = 'string' AND length(event->>'key') BETWEEN 1 AND 200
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
-- So that finding a run's stop takes no longer as the run grows.
CREATE INDEX IF NOT EXISTS "simulated_order_events_stop_idx"
  ON "simulated_order_events" ("run_id", "seq") WHERE event->>'type' = 'stop';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mantua_guard_simulated_order_events() RETURNS trigger
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'simulated_order_events is append-only: % refused', TG_OP
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.seq > 1 AND NOT EXISTS (
    SELECT 1 FROM public.simulated_order_events WHERE run_id = NEW.run_id AND seq = NEW.seq - 1
  ) THEN
    RAISE EXCEPTION 'simulated_order_events: event % of run % has no predecessor', NEW.seq, NEW.run_id
      USING ERRCODE = 'restrict_violation';
  END IF;
  NEW.recorded_at := clock_timestamp();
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
