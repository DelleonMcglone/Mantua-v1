/**
 * Task 031 — what the in-app views show: recent events with what each
 * one triggered, alerts (the operator's, or one user's) with their
 * deliveries, the last runs with their latency, and saving a user's alert
 * settings as a new version. Read-only apart from the settings insert.
 */

import { and, desc, eq, gte, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import {
  eventAlertSettings,
  monitorAlertDeliveries,
  monitorAlerts,
} from "../../db/schema/event-alerts.ts";
import { monitorActions, monitorRuns } from "../../db/schema/event-monitor.ts";
import type { AlertSettings } from "./alert-settings.ts";
import { alertSettingsOf, recentEvents } from "./log-read.ts";

/** @returns a user's alerts since a time, newest first, each with its delivery attempts */
export async function alertsOf(db: DB, userId: string, sinceMs: number) {
  const rows = await db
    .select()
    .from(monitorAlerts)
    .where(and(eq(monitorAlerts.userId, userId), gte(monitorAlerts.createdAt, new Date(sinceMs))))
    .orderBy(desc(monitorAlerts.createdAt));
  const ids = rows.map((r) => r.id);
  const del = ids.length
    ? await db
        .select()
        .from(monitorAlertDeliveries)
        .where(inArray(monitorAlertDeliveries.alertId, ids))
    : [];
  return rows.map((r) => ({
    id: r.id,
    priority: r.priority,
    title: r.title,
    happened: r.happened as string[],
    affects: r.affects as string[],
    mantuaDid: r.mantuaDid as string[],
    link: r.link,
    mode: r.mode,
    createdAt: r.createdAt.toISOString(),
    deliverAfter: r.deliverAfter.toISOString(),
    deliveries: del
      .filter((d) => d.alertId === r.id)
      .map((d) => ({ channel: d.channel, outcome: d.outcome, detail: d.detail })),
  }));
}

/** @returns the operator's view: recent events with their actions, operator alerts and the last runs */
export async function operatorView(db: DB, sinceMs: number) {
  const events = (await recentEvents(db, sinceMs)).sort((a, b) => b.eventMs - a.eventMs);
  const ids = events.map((e) => e.id);
  const acts = ids.length
    ? await db.select().from(monitorActions).where(inArray(monitorActions.eventId, ids))
    : [];
  const runs = await db.select().from(monitorRuns).orderBy(desc(monitorRuns.until)).limit(12);
  return {
    events: events.map((e) => ({
      id: e.id,
      version: e.version,
      type: e.type,
      severity: e.severity,
      rule: e.severityRule,
      summary: e.summary,
      gameIds: e.entities.gameIds,
      at: new Date(e.eventMs).toISOString(),
      detectedAt: new Date(e.detectedMs).toISOString(),
      sources: e.signals.map(
        (s) => `${s.stream}: ${s.source.kind}${s.source.tier ? ` (${s.source.tier})` : ""}`,
      ),
      reaction: e.reaction,
      actions: acts
        .filter((a) => a.eventId === e.id)
        .map((a) => ({
          kind: a.kind,
          target: a.target,
          said: (a.outcome as { said?: string }).said ?? a.detail,
        })),
    })),
    alerts: await alertsOf(db, "operator", sinceMs),
    runs: runs.map((r) => ({
      at: r.until.toISOString(),
      status: r.status,
      detail: r.detail,
      latency: r.latency,
    })),
  };
}

/** Saves the user's alert settings as a new version. @returns the version */
export async function saveAlertSettings(
  db: DB,
  userId: string,
  settings: AlertSettings,
  now: number,
): Promise<number> {
  const { version } = await alertSettingsOf(db, userId);
  await db
    .insert(eventAlertSettings)
    .values({ userId, version: version + 1, settings, createdAt: new Date(now) });
  return version + 1;
}
