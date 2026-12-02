/**
 * Task 010 — the model lifecycle log and the shadow run log (migration
 * 0041), both append-only (UPDATE and DELETE refused by trigger).
 * `model_lifecycle_events`: one row per lifecycle event; the registry
 * state is replayed from it (lib/lifecycle/events.ts). `shadow_runs`: one
 * row per (recorder run, model, decision time) with status, latency,
 * counts and the input snapshot id.
 */

import { index, integer, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";

export const modelLifecycleEvents = pgTable(
  "model_lifecycle_events",
  {
    id: serial("id").primaryKey(),
    slot: varchar("slot", { length: 64 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    model: varchar("model", { length: 64 }),
    version: varchar("version", { length: 96 }),
    actor: varchar("actor", { length: 128 }).notNull(),
    reason: text("reason").notNull(),
    evidence: text("evidence"),
    approvalBy: varchar("approval_by", { length: 128 }),
    approvalStatement: text("approval_statement"),
    frozenHash: varchar("frozen_hash", { length: 96 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("model_lifecycle_events_slot").on(t.slot, t.id)],
);

export const shadowRuns = pgTable(
  "shadow_runs",
  {
    id: serial("id").primaryKey(),
    runId: varchar("run_id", { length: 64 }).notNull(),
    snapshotId: varchar("snapshot_id", { length: 32 }).notNull(),
    model: varchar("model", { length: 64 }).notNull(),
    modelVersion: varchar("model_version", { length: 96 }),
    decision: varchar("decision", { length: 16 }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    latencyMs: integer("latency_ms").notNull(),
    due: integer("due").notNull(),
    forecasts: integer("forecasts").notNull(),
    invalid: integer("invalid").notNull(),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("shadow_runs_model").on(t.model, t.decision, t.createdAt)],
);

export type LifecycleRow = typeof modelLifecycleEvents.$inferSelect;
export type ShadowRunRow = typeof shadowRuns.$inferInsert;
