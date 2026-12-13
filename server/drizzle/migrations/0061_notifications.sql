-- The in-app notification inbox (owner, 2026-12-13): one row per confirmed
-- event per user, with its read state. (user_id, tag) makes every
-- notification idempotent, like push_deliveries (0023).
--
-- Idempotent (IF NOT EXISTS) per the 0009 convention.
CREATE TABLE IF NOT EXISTS "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"tag" varchar(160) NOT NULL,
	"topic" varchar(16) NOT NULL,
	"mode" varchar(8) DEFAULT 'live' NOT NULL,
	"tone" varchar(8) DEFAULT 'info' NOT NULL,
	"title" varchar(160) NOT NULL,
	"body" text NOT NULL,
	"url" varchar(400) NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "notifications_user_tag_uq" UNIQUE("user_id","tag")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_user_time_idx" ON "notifications" USING btree ("user_id","created_at");
