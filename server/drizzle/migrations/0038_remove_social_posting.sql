-- 0038 — the social agent is removed (D-151, 2026-11-13): no posting through
-- the deployment's X account, no per-user X connection, no post record.
-- The sealed OAuth tokens in social_connections are destroyed with the
-- table. agent_social_profiles stays (the public page's handle, name, bio
-- and visibility) and loses its posting columns; its name is unchanged so
-- no data moves.
DROP TABLE IF EXISTS "social_connections";--> statement-breakpoint
DROP TABLE IF EXISTS "social_posts";--> statement-breakpoint
ALTER TABLE "agent_social_profiles" DROP COLUMN IF EXISTS "platform";--> statement-breakpoint
ALTER TABLE "agent_social_profiles" DROP COLUMN IF EXISTS "posting_enabled";--> statement-breakpoint
ALTER TABLE "agent_social_profiles" DROP COLUMN IF EXISTS "posting_policy";
