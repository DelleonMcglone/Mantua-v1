-- Halt watchdog dead-man's switch: the last run of a scheduled safety job.
-- A missing or old successful run raises `halt_watchdog_stale`
-- (lib/alerts.ts). Heartbeats are overwritten in place; they are not a record.
CREATE TABLE IF NOT EXISTS "ops_heartbeats" (
  "name" varchar(64) PRIMARY KEY NOT NULL,
  "last_run_at" timestamp with time zone NOT NULL,
  "last_ok_at" timestamp with time zone,
  "detail" jsonb
);
