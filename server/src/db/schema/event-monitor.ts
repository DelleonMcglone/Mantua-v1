import {
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 031 — the event log (migration 0055): monitor runs with their
 * latency, events by id and version, and the routing actions with their
 * outcomes. All insert-only.
 */
const at = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const recordedAt = () => timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow();

export const monitorRuns = pgTable(
  "monitor_runs",
  {
    id: varchar("id", { length: 40 }).primaryKey(),
    startedAt: at("started_at").notNull(),
    finishedAt: at("finished_at").notNull(),
    since: at("since").notNull(),
    until: at("until").notNull(),
    settingsVersion: integer("settings_version").notNull(),
    counts: jsonb("counts").notNull(),
    latency: jsonb("latency").notNull(),
    status: varchar("status", { length: 12 }).notNull(),
    detail: text("detail").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [index("monitor_runs_until").on(t.until)],
);

export const monitorEvents = pgTable(
  "monitor_events",
  {
    id: serial("id").primaryKey(),
    eventId: varchar("event_id", { length: 20 }).notNull(),
    version: integer("version").notNull(),
    key: text("key").notNull(),
    runId: varchar("run_id", { length: 40 }).notNull(),
    type: varchar("type", { length: 20 }).notNull(),
    severity: varchar("severity", { length: 8 }).notNull(),
    severityRule: varchar("severity_rule", { length: 40 }).notNull(),
    entities: jsonb("entities").notNull(),
    eventAt: at("event_at").notNull(),
    publishedAt: at("published_at").notNull(),
    detectedAt: at("detected_at").notNull(),
    signals: jsonb("signals").notNull(),
    reaction: jsonb("reaction").notNull(),
    summary: text("summary").notNull(),
    settingsVersion: integer("settings_version").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [
    uniqueIndex("monitor_events_version").on(t.eventId, t.version),
    index("monitor_events_event_at").on(t.eventAt),
  ],
);

export const monitorActions = pgTable(
  "monitor_actions",
  {
    id: serial("id").primaryKey(),
    runId: varchar("run_id", { length: 40 }).notNull(),
    eventId: varchar("event_id", { length: 20 }).notNull(),
    eventVersion: integer("event_version").notNull(),
    kind: varchar("kind", { length: 20 }).notNull(),
    gameId: varchar("game_id", { length: 32 }).notNull(),
    target: varchar("target", { length: 128 }).notNull(),
    side: varchar("side", { length: 4 }),
    detail: text("detail").notNull(),
    outcome: jsonb("outcome").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [index("monitor_actions_event").on(t.eventId, t.id)],
);
