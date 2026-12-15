-- Homepage and agent UX spec, P2: anonymous usage counts for the Ask
-- Mantua assistant and the home page's two cards. One row per event: a
-- name from a fixed list, phone or desktop, and for a few events how long
-- after the page loaded it happened. No user, wallet, address, IP, user
-- agent, session id or conversation text is stored, so rows cannot be
-- tied to a person or to each other.
-- Written only while the owner's USAGE_EVENTS switch is "1"; empty until
-- then. A new table, nothing rewritten. Idempotent per the 0009 convention.
CREATE TABLE IF NOT EXISTS "usage_events" (
  "id" bigserial PRIMARY KEY,
  "name" varchar(40) NOT NULL,
  "surface" varchar(8) NOT NULL,
  "elapsed_ms" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "usage_events_created_idx" ON "usage_events" ("created_at");
