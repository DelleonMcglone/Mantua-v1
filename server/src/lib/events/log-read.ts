/**
 * Task 031 — reading the event log: the latest version of recent events
 * (to merge with), the last status seen per player and game (to detect
 * changes), the alerts already made (to bundle and throttle), alerts
 * waiting for delivery, the user's alert settings and the last run.
 * Read-only.
 */

import { and, desc, eq, gte, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import {
  eventAlertSettings,
  monitorAlertDeliveries,
  monitorAlerts,
} from "../../db/schema/event-alerts.ts";
import { monitorEvents, monitorRuns } from "../../db/schema/event-monitor.ts";
import {
  alertSettingsSchema,
  DEFAULT_ALERT_SETTINGS,
  type AlertSettings,
} from "./alert-settings.ts";
import type { Prior } from "./alerts.ts";
import { statusKey } from "./detect-status.ts";
import type { Logged } from "./store.ts";
import type { Entities, MonitoredEvent, Reaction, Signal } from "./types.ts";

type Row = typeof monitorEvents.$inferSelect;
const toLogged = (r: Row): Logged => ({
  id: r.eventId,
  version: r.version,
  key: r.key,
  type: r.type as MonitoredEvent["type"],
  severity: r.severity as MonitoredEvent["severity"],
  severityRule: r.severityRule,
  entities: r.entities as Entities,
  eventMs: r.eventAt.getTime(),
  publishedMs: r.publishedAt.getTime(),
  detectedMs: r.detectedAt.getTime(),
  signals: r.signals as Signal[],
  reaction: r.reaction as Reaction,
  summary: r.summary,
});

/** @returns the latest version of each event that happened at or after `sinceMs` */
export async function recentEvents(db: DB, sinceMs: number): Promise<Logged[]> {
  const rows = await db
    .select()
    .from(monitorEvents)
    .where(gte(monitorEvents.eventAt, new Date(sinceMs)))
    .orderBy(monitorEvents.id);
  const best = new Map<string, Row>();
  for (const r of rows) if ((best.get(r.eventId)?.version ?? 0) < r.version) best.set(r.eventId, r);
  return [...best.values()].map(toLogged);
}

/** @returns the last status class seen per player and game, from logged news and status signals */
export function lastStatus(events: readonly Logged[]): Map<string, string> {
  const out = new Map<string, { ms: number; cls: string }>();
  for (const s of events.flatMap((e) => e.signals))
    if (s.stream === "status" && s.statusClass)
      for (const p of s.entities.playerIds)
        for (const g of s.entities.gameIds) {
          const k = statusKey(p, g);
          if ((out.get(k)?.ms ?? -1) <= s.eventMs)
            out.set(k, { ms: s.eventMs, cls: s.statusClass });
        }
  return new Map([...out].map(([k, v]) => [k, v.cls]));
}

/** @returns the alerts made for a user since a time, one entry per event */
export async function priorAlerts(db: DB, userId: string, sinceMs: number): Promise<Prior[]> {
  const t = monitorAlerts;
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.userId, userId), gte(t.createdAt, new Date(sinceMs))));
  return rows.flatMap((r) =>
    (r.eventIds as string[]).map((eventId) => ({
      eventId,
      severity: r.priority as Prior["severity"],
      gameIds: r.gameIds as string[],
      createdMs: r.createdAt.getTime(),
    })),
  );
}

/** @returns alerts due by `now` with no attempt yet on `channel` */
export async function dueAlerts(db: DB, channel: "push" | "email", now: number) {
  const rows = await db
    .select()
    .from(monitorAlerts)
    .where(
      and(
        lte(monitorAlerts.deliverAfter, new Date(now)),
        gte(monitorAlerts.createdAt, new Date(now - 86_400_000)),
      ),
    );
  const tried = await db
    .select()
    .from(monitorAlertDeliveries)
    .where(eq(monitorAlertDeliveries.channel, channel));
  const done = new Set(tried.map((d) => d.alertId));
  return rows.filter((r) => !done.has(r.id));
}

/** @returns the user's latest alert settings and their version (version 0: the defaults) */
export async function alertSettingsOf(
  db: DB,
  userId: string,
): Promise<{ version: number; settings: AlertSettings }> {
  const t = eventAlertSettings;
  const r = (
    await db.select().from(t).where(eq(t.userId, userId)).orderBy(desc(t.version)).limit(1)
  ).at(0);
  if (!r) return { version: 0, settings: DEFAULT_ALERT_SETTINGS };
  return { version: r.version, settings: alertSettingsSchema.parse(r.settings) };
}

/** @returns the last run's window end, or null before the first run */
export async function lastRunUntil(db: DB): Promise<number | null> {
  const r = (await db.select().from(monitorRuns).orderBy(desc(monitorRuns.until)).limit(1)).at(0);
  return r ? r.until.getTime() : null;
}

/** True when the operator was already told within the hour that detection is behind. */
export async function behindAlertedSince(db: DB, sinceMs: number): Promise<boolean> {
  const t = monitorAlerts;
  const rows = await db
    .select({ id: t.id })
    .from(t)
    .where(
      and(eq(t.userId, "operator"), eq(t.link, "/ops/events"), gte(t.createdAt, new Date(sinceMs))),
    )
    .limit(1);
  return rows.length > 0;
}
