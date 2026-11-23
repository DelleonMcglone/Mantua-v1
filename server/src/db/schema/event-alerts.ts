import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 031 — alerts and what events change elsewhere (migration 0055):
 * alerts and their deliveries per channel, per-user alert settings as
 * versions, preview invalidations (Task 028 reads them) and
 * information-timing flags (Task 009). All insert-only.
 */
const at = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const recordedAt = () => timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow();

export const monitorAlerts = pgTable(
  "monitor_alerts",
  {
    id: serial("id").primaryKey(),
    runId: varchar("run_id", { length: 40 }).notNull(),
    userId: varchar("user_id", { length: 64 }).notNull(),
    priority: varchar("priority", { length: 8 }).notNull(),
    gameIds: jsonb("game_ids").notNull(),
    eventIds: jsonb("event_ids").notNull(),
    title: text("title").notNull(),
    happened: jsonb("happened").notNull(),
    affects: jsonb("affects").notNull(),
    mantuaDid: jsonb("mantua_did").notNull(),
    link: text("link").notNull(),
    mode: varchar("mode", { length: 8 }).notNull(),
    createdAt: at("created_at").notNull(),
    deliverAfter: at("deliver_after").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [index("monitor_alerts_user").on(t.userId, t.createdAt)],
);

export const monitorAlertDeliveries = pgTable(
  "monitor_alert_deliveries",
  {
    id: serial("id").primaryKey(),
    alertId: integer("alert_id").notNull(),
    channel: varchar("channel", { length: 8 }).notNull(),
    at: at("at").notNull(),
    outcome: varchar("outcome", { length: 24 }).notNull(),
    detail: text("detail").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [uniqueIndex("monitor_alert_deliveries_once").on(t.alertId, t.channel)],
);

export const eventAlertSettings = pgTable(
  "event_alert_settings",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id", { length: 64 }).notNull(),
    version: integer("version").notNull(),
    settings: jsonb("settings").notNull(),
    createdAt: at("created_at").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [uniqueIndex("event_alert_settings_version").on(t.userId, t.version)],
);

export const previewEventInvalidations = pgTable(
  "preview_event_invalidations",
  {
    id: serial("id").primaryKey(),
    previewId: varchar("preview_id", { length: 40 }).notNull(),
    eventId: varchar("event_id", { length: 20 }).notNull(),
    eventVersion: integer("event_version").notNull(),
    at: at("at").notNull(),
    reason: text("reason").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [index("preview_event_invalidations_preview").on(t.previewId)],
);

export const eventTimingFlags = pgTable(
  "event_timing_flags",
  {
    id: serial("id").primaryKey(),
    gameId: varchar("game_id", { length: 32 }).notNull(),
    eventId: varchar("event_id", { length: 20 }).notNull(),
    at: at("at").notNull(),
    movePoints: numeric("move_points", { precision: 8, scale: 4 }),
    explained: boolean("explained").notNull(),
    detail: text("detail").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [index("event_timing_flags_game").on(t.gameId, t.at)],
);
