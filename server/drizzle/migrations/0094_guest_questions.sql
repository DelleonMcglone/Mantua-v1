-- Product-first onboarding: one row per question a signed-out visitor asks
-- the home chat, so the three-question allowance is counted here and not in
-- the browser. No question or answer text, account, or IP address is stored:
-- `guest_key` is a hash of a random cookie and `network_key` a keyed hash of
-- the network address. Rows are deleted after 30 days
-- by the daily schedule job (`pruneGuestQuestions`). Idempotent per the 0009 convention.
CREATE TABLE IF NOT EXISTS "guest_questions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "guest_key" varchar(68) NOT NULL,
  "network_key" varchar(64) NOT NULL,
  "state" varchar(10) DEFAULT 'held' NOT NULL,
  "asked_at" timestamp with time zone DEFAULT now() NOT NULL,
  "settled_at" timestamp with time zone,
  CONSTRAINT "guest_questions_state" CHECK (state IN ('held', 'answered', 'abandoned', 'failed')),
  CONSTRAINT "guest_questions_settled" CHECK ((state = 'held') = (settled_at IS NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "guest_questions_guest_idx" ON "guest_questions" ("guest_key", "asked_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "guest_questions_asked_idx" ON "guest_questions" ("asked_at");
