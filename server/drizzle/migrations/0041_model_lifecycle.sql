-- Task 010 — the model lifecycle log and the shadow run log, both
-- append-only. The lifecycle state (models, the production model, the kill
-- switch) is never stored: it is replayed from model_lifecycle_events in id
-- order (server/src/lib/lifecycle/events.ts). The seed records the
-- registry as of 2026-11-20 (owner decisions in docs/tasks/010-shadow-mode.md):
-- the deployed estimator in production, three shadow candidates, the rest in
-- development. Seeded only when the log is empty, so re-running is a no-op.
-- Idempotent (IF NOT EXISTS / DROP TRIGGER IF EXISTS) per the 0009 rule.
CREATE TABLE IF NOT EXISTS "model_lifecycle_events" (
  "id" serial PRIMARY KEY,
  "slot" varchar(64) NOT NULL,
  "kind" varchar(16) NOT NULL,
  "model" varchar(64),
  "version" varchar(96),
  "actor" varchar(128) NOT NULL,
  "reason" text NOT NULL,
  "evidence" text,
  "approval_by" varchar(128),
  "approval_statement" text,
  "frozen_hash" varchar(96),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_lifecycle_events_slot" ON "model_lifecycle_events" ("slot", "id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "shadow_runs" (
  "id" serial PRIMARY KEY,
  "run_id" varchar(64) NOT NULL,
  "snapshot_id" varchar(32) NOT NULL,
  "model" varchar(64) NOT NULL,
  "model_version" varchar(96),
  "decision" varchar(16) NOT NULL,
  "status" varchar(16) NOT NULL,
  "latency_ms" integer NOT NULL,
  "due" integer NOT NULL,
  "forecasts" integer NOT NULL,
  "invalid" integer NOT NULL,
  "error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shadow_runs_model" ON "shadow_runs" ("model", "decision", "created_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mantua_refuse_lifecycle_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (Task 010): % refused', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS model_lifecycle_events_immutable ON "model_lifecycle_events";
--> statement-breakpoint
CREATE TRIGGER model_lifecycle_events_immutable
  BEFORE UPDATE OR DELETE ON "model_lifecycle_events"
  FOR EACH ROW EXECUTE FUNCTION mantua_refuse_lifecycle_mutation();
--> statement-breakpoint
DROP TRIGGER IF EXISTS shadow_runs_immutable ON "shadow_runs";
--> statement-breakpoint
CREATE TRIGGER shadow_runs_immutable
  BEFORE UPDATE OR DELETE ON "shadow_runs"
  FOR EACH ROW EXECUTE FUNCTION mantua_refuse_lifecycle_mutation();
--> statement-breakpoint
INSERT INTO "model_lifecycle_events"
  ("id", "slot", "kind", "model", "version", "actor", "reason", "evidence", "approval_by", "approval_statement", "frozen_hash")
SELECT * FROM (VALUES
  (1, 'nfl-win-probability', 'register', 'v_fix_structural', 'task-003+82bd451eb7f9', 'migration 0041 (Task 010)', 'Task 003 version deployed since D-154 (the live estimator weights)', NULL, NULL, NULL, NULL),
  (2, 'nfl-win-probability', 'enter-shadow', 'v_fix_structural', 'task-003+82bd451eb7f9', 'migration 0041 (Task 010)', 'frozen by code hash (Task 007, docs/vault/frozen.json)', NULL, NULL, NULL, '82bd451eb7f9'),
  (3, 'nfl-win-probability', 'promote', 'v_fix_structural', 'task-003+82bd451eb7f9', 'migration 0041 (Task 010)', 'grandfathered production model (owner decision 2026-11-20)', 'D-154, D-155; docs/tasks/010-shadow-mode.md', 'owner', 'Register the estimator as production (owner answer, 2026-11-20, Task 010): records what users see today, grandfathered from the 2026-11-16 decision to keep the live weights (D-155).', NULL),
  (4, 'nfl-win-probability', 'register', 'v_adjustments', 'task-004+0f45c5191a20', 'migration 0041 (Task 010)', 'Task 004 recommended it as the shadow-mode candidate', NULL, NULL, NULL, NULL),
  (5, 'nfl-win-probability', 'enter-shadow', 'v_adjustments', 'task-004+0f45c5191a20', 'migration 0041 (Task 010)', 'frozen by code hash (Task 007); recorded live since 2026-11-20', NULL, NULL, NULL, '0f45c5191a20'),
  (6, 'nfl-win-probability', 'register', 'synthesis', 'syn-d7f22b1bb39d', 'migration 0041 (Task 010)', 'Task 008 production synthesis version for kickoff − 24 h (D-160)', NULL, NULL, NULL, NULL),
  (7, 'nfl-win-probability', 'enter-shadow', 'synthesis', 'syn-d7f22b1bb39d', 'migration 0041 (Task 010)', 'D-160: shadow mode recommended, as a recording', NULL, NULL, NULL, 'syn-d7f22b1bb39d'),
  (8, 'nfl-win-probability', 'register', 'synthesis', 'syn-d59e79ed6c19', 'migration 0041 (Task 010)', 'Task 008 production synthesis version for kickoff − 1 h (D-160)', NULL, NULL, NULL, NULL),
  (9, 'nfl-win-probability', 'enter-shadow', 'synthesis', 'syn-d59e79ed6c19', 'migration 0041 (Task 010)', 'D-160: shadow mode recommended, as a recording', NULL, NULL, NULL, 'syn-d59e79ed6c19'),
  (10, 'nfl-win-probability', 'register', 'shadow-elo', 'elo-shadow-k28-h35-c0.5-elo-seed-2026.1', 'migration 0041 (Task 010)', 'Task 087 shadow Elo (D-134)', NULL, NULL, NULL, NULL),
  (11, 'nfl-win-probability', 'enter-shadow', 'shadow-elo', 'elo-shadow-k28-h35-c0.5-elo-seed-2026.1', 'migration 0041 (Task 010)', 'in shadow since 2026-11-03 (D-134); owner decision 2026-11-20 to bring it under the lifecycle', NULL, NULL, NULL, 'elo-seed-2026.1'),
  (12, 'nfl-win-probability', 'register', 'margin-rating', '1.0.0+0f45c5191a20', 'migration 0041 (Task 010)', 'Task 005 model; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (13, 'nfl-win-probability', 'register', 'efficiency', '1.0.0+0f45c5191a20', 'migration 0041 (Task 010)', 'Task 005 model; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (14, 'nfl-win-probability', 'register', 'team-stats-logistic', '1.0.0+0f45c5191a20', 'migration 0041 (Task 010)', 'Task 005 model; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (15, 'nfl-win-probability', 'register', 'elo', '1.0.0+0f45c5191a20', 'migration 0041 (Task 010)', 'Task 005 model; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (16, 'nfl-win-probability', 'register', 'qb', '1.0.0+0f45c5191a20', 'migration 0041 (Task 010)', 'Task 005 model; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (17, 'nfl-win-probability', 'register', 'injury', '1.0.0+0f45c5191a20', 'migration 0041 (Task 010)', 'Task 005 model; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (18, 'nfl-win-probability', 'register', 'rest', '1.0.0+0f45c5191a20', 'migration 0041 (Task 010)', 'Task 005 model; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (19, 'nfl-win-probability', 'register', 'home', '1.0.0+0f45c5191a20', 'migration 0041 (Task 010)', 'Task 005 model; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (20, 'nfl-win-probability', 'register', 'v_current', 'task-003+82bd451eb7f9', 'migration 0041 (Task 010)', 'Task 003 version; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (21, 'nfl-win-probability', 'register', 'v_fix_structural_platt', 'task-003+82bd451eb7f9', 'migration 0041 (Task 010)', 'Task 003 version; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (22, 'nfl-win-probability', 'register', 'v_fix_structural_beta', 'task-003+82bd451eb7f9', 'migration 0041 (Task 010)', 'Task 003 version; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL),
  (23, 'nfl-win-probability', 'register', 'v_fix_structural_isotonic', 'task-003+82bd451eb7f9', 'migration 0041 (Task 010)', 'Task 003 version; Task 007 verdict "market is more reliable", no shadow recommendation', NULL, NULL, NULL, NULL)
) AS seed
WHERE NOT EXISTS (SELECT 1 FROM "model_lifecycle_events");
--> statement-breakpoint
SELECT setval(pg_get_serial_sequence('model_lifecycle_events', 'id'), GREATEST((SELECT max("id") FROM "model_lifecycle_events"), 1));
