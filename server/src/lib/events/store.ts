/**
 * Task 031 — writing the event log (migration 0055), insert-only: events
 * by id and version, routing actions with their outcomes, alerts and
 * their deliveries, preview invalidations and timing flags.
 */

import type { DB } from "../../db/client.ts";
import {
  eventTimingFlags,
  monitorAlertDeliveries,
  monitorAlerts,
  previewEventInvalidations,
} from "../../db/schema/event-alerts.ts";
import { monitorActions, monitorEvents } from "../../db/schema/event-monitor.ts";
import type { Alert } from "./alerts.ts";
import type { MonitoredEvent, RouteAction } from "./types.ts";

export type Logged = MonitoredEvent & { key: string; version: number };

/** @param events new events and new versions */
export async function saveEvents(
  db: DB,
  runId: string,
  events: readonly Logged[],
  settingsVersion: number,
): Promise<void> {
  if (events.length === 0) return;
  await db.insert(monitorEvents).values(
    events.map((e) => ({
      eventId: e.id,
      version: e.version,
      key: e.key,
      runId,
      type: e.type,
      severity: e.severity,
      severityRule: e.severityRule,
      entities: e.entities,
      eventAt: new Date(e.eventMs),
      publishedAt: new Date(e.publishedMs),
      detectedAt: new Date(e.detectedMs),
      signals: e.signals,
      reaction: e.reaction,
      summary: e.summary,
      settingsVersion,
    })),
  );
}

/** @param done each action with the version of the event it came from and its outcome */
export async function saveActions(
  db: DB,
  runId: string,
  done: readonly { action: RouteAction; version: number; outcome: object }[],
): Promise<void> {
  if (done.length === 0) return;
  await db.insert(monitorActions).values(
    done.map(({ action: a, version, outcome }) => ({
      runId,
      eventId: a.eventId,
      eventVersion: version,
      kind: a.kind,
      gameId: a.gameId,
      target: a.target,
      side: a.side,
      detail: a.detail,
      outcome,
    })),
  );
}

/** @returns the stored alerts' ids, in order */
export async function saveAlerts(
  db: DB,
  runId: string,
  alerts: readonly Alert[],
): Promise<number[]> {
  if (alerts.length === 0) return [];
  const rows = await db
    .insert(monitorAlerts)
    .values(
      alerts.map((a) => ({
        runId,
        userId: a.userId,
        priority: a.priority,
        gameIds: a.gameIds,
        eventIds: a.eventIds,
        title: a.title,
        happened: a.happened,
        affects: a.affects,
        mantuaDid: a.mantuaDid,
        link: a.link,
        mode: a.mode,
        createdAt: new Date(a.createdMs),
        deliverAfter: new Date(a.deliverAfterMs),
      })),
    )
    .returning({ id: monitorAlerts.id });
  return rows.map((r) => r.id);
}

/** One delivery attempt per alert and channel; a second is refused by the unique index. */
export async function saveDelivery(
  db: DB,
  alertId: number,
  channel: "in_app" | "push" | "email",
  at: number,
  outcome: string,
  detail: string,
): Promise<void> {
  await db
    .insert(monitorAlertDeliveries)
    .values({ alertId, channel, at: new Date(at), outcome, detail })
    .onConflictDoNothing();
}

/** Task 028 reads these as reasons a preview is no longer valid. */
export async function invalidatePreview(
  db: DB,
  previewId: string,
  e: Logged,
  at: number,
): Promise<void> {
  await db.insert(previewEventInvalidations).values({
    previewId,
    eventId: e.id,
    eventVersion: e.version,
    at: new Date(at),
    reason: e.summary,
  });
}

/** Task 009's information-timing flag for a game: it moved, and whether news explains it. */
export async function flagTiming(db: DB, gameId: string, e: Logged, at: number): Promise<void> {
  const move = e.signals.find((s) => s.measure === "price")?.magnitude ?? null;
  await db.insert(eventTimingFlags).values({
    gameId,
    eventId: e.id,
    at: new Date(at),
    movePoints: move === null ? null : String(move),
    explained: e.type !== "unexplained_move",
    detail: e.summary,
  });
}
