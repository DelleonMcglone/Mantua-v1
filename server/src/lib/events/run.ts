/**
 * Task 031 — one monitor run: read the three streams since the last run,
 * detect and merge events, route each to what it affects and carry the
 * actions out, build and store alerts for every recipient (the operator,
 * in-app, and each user who saved alert settings), deliver what is due,
 * and record the run with its latency. Nothing here changes a model input
 * or touches an order.
 */

import { randomUUID } from "node:crypto";
import type { DB } from "../../db/client.ts";
import { monitorRuns } from "../../db/schema/event-monitor.ts";
import type { InjuryRow } from "../adjust/injuries.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import type { DispatchDeps } from "../push/dispatch.ts";
import type { Crosswalk } from "../research/linking.ts";
import { marketSeries } from "../research/market-read.ts";
import { versionsRecordedBetween } from "../research/store-read.ts";
import { applyActions, type ApplyFlags } from "./apply.ts";
import { routeContext } from "./context-read.ts";
import { alertAll } from "./alert-run.ts";
import { deliverDue } from "./deliver.ts";
import { reportFor, tick } from "./engine.ts";
import { behindAlert, runLatency, stalled } from "./latency.ts";
import { behindAlertedSince, lastRunUntil, recentEvents } from "./log-read.ts";
import { marketFeeds, watchedGames } from "./market-read.ts";
import { route } from "./route.ts";
import { monitorSettingsAt } from "./settings.ts";
import { feedObservations } from "./status-read.ts";
import { saveActions, saveAlerts, saveDelivery, saveEvents } from "./store.ts";

export interface MonitorEnv {
  games: CanonicalGame[];
  crosswalk: Crosswalk;
  reportRows: InjuryRow[];
  flags: ApplyFlags;
  push: DispatchDeps;
}
const MAX_WINDOW_MS = 24 * 3_600_000;

/** @returns the run's id, window, events, actions and alerts */
export async function runMonitor(db: DB, env: MonitorEnv, now: number) {
  const runId = `MR-${randomUUID()}`;
  const v = monitorSettingsAt(now);
  const s = v.settings;
  const last = await lastRunUntil(db);
  const since = Math.max(last ?? now - 30 * 60_000, now - MAX_WINDOW_MS);
  const watched = watchedGames(env.games, now);
  const ids = watched.map((g) => g.gameId);
  const errors: string[] = [];
  const safe = <T>(name: string, p: Promise<T>, fallback: T): Promise<T> =>
    p.catch((e: unknown) => {
      errors.push(`${name}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
      return fallback;
    });
  const { ctx, exposure } = await routeContext(db, ids, now);
  const noSeries: Awaited<ReturnType<typeof marketSeries>> = new Map();
  const market = await safe("market series", marketSeries(db, watched, now), noSeries);
  const { feeds, incidents } = await safe(
    "market stream",
    marketFeeds(db, watched, since, now, s),
    { feeds: [], incidents: [] },
  );
  const feed = await safe(
    "injury feed",
    feedObservations(db, env.games, env.crosswalk, since, now),
    [],
  );
  const findings = await safe("research findings", versionsRecordedBetween(db, since, now), []);
  const events = tick(
    {
      sinceMs: since,
      untilMs: now,
      findings,
      status: [...reportFor(env.reportRows, env.games, env.crosswalk, since, now), ...feed],
      feeds,
      incidents,
      logged: await recentEvents(db, now - 3 * 86_400_000),
      positionGames: ctx.positionGames,
      callGames: new Set(ctx.calls.map((c) => c.gameId)),
      series: new Map([...market].map(([g, m]) => [g, m.series])),
      positions: new Map([...env.crosswalk.byGsis].map(([id, p]) => [id, p.position])),
    },
    s,
  );
  await saveEvents(db, runId, events, v.version);
  const done = await applyActions(
    db,
    events.flatMap((e) => route(e, ctx)),
    new Map(events.map((e) => [e.id, e])),
    exposure,
    env.flags,
    now,
  );
  await saveActions(
    db,
    runId,
    done.map((d) => ({ ...d, outcome: { ...d.outcome, said: d.said } })),
  );
  const alerts = await alertAll(db, runId, events, done, exposure, now);
  const latency = runLatency(events, alerts, s);
  const stall = stalled(last, now, s);
  const behind = [
    stall,
    ...latency.behind,
    ...errors.map((e) => `stream unavailable: ${e}`),
  ].filter((x): x is string => x !== null);
  if (behind.length && !(await behindAlertedSince(db, now - 3_600_000))) {
    for (const id of await saveAlerts(db, runId, [behindAlert(behind, now)]))
      await saveDelivery(db, id, "in_app", now, "shown", "listed in the app");
  }
  const delivered = await deliverDue(db, env.push, now);
  await db.insert(monitorRuns).values({
    id: runId,
    startedAt: new Date(now),
    finishedAt: new Date(),
    since: new Date(since),
    until: new Date(now),
    settingsVersion: v.version,
    counts: {
      streamErrors: errors,
      events: events.length,
      actions: done.length,
      alerts: alerts.length,
      delivered,
      signals: { feeds: feeds.length },
    },
    latency,
    status: behind.length ? "behind" : "ok",
    detail: behind.join("; ") || "within targets",
  });
  return { runId, since, until: now, events, actions: done, alerts, latency, stall };
}
