-- Track A2: one row per named job that must not run twice at once (the
-- resolution sweep, the backfill workflow's sweep and the manual override
-- share "resolution"). A lease is taken by inserting the row, or by
-- replacing it once it has expired, so a crashed run frees the job after
-- its time to live. Idempotent per the 0009 convention.
CREATE TABLE IF NOT EXISTS "job_leases" (
  "name" varchar(64) PRIMARY KEY NOT NULL,
  "holder" varchar(64) NOT NULL,
  "acquired_at" timestamp with time zone NOT NULL,
  "expires_at" timestamp with time zone NOT NULL
);
