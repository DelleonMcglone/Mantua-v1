/**
 * Task 031 — alerts from a run's events, pure. Rules (version 1):
 *
 *  - Low-severity events are logged, not alerted.
 *  - Events on the same game in one run are bundled into one alert, and a
 *    later event on a game alerted within `bundleMinutes` joins that
 *    alert's bundle instead of alerting again (it is listed in-app).
 *  - An event alerts once; a new version alerts again only if its
 *    severity rose.
 *  - Priority is the bundle's highest severity. Outside quiet hours and
 *    under `maxPerHour`, it is delivered now; otherwise it waits for the
 *    end of the quiet hours or the hour. High priority is never held.
 *
 * Each alert says what happened, what it affects, what Mantua did, and
 * links to the details.
 */

import { quietUntil, type AlertSettings } from "./alert-settings.ts";
import type { MonitoredEvent, Severity } from "./types.ts";

export interface Alert {
  userId: string;
  priority: Severity;
  gameIds: string[];
  eventIds: string[];
  title: string;
  happened: string[];
  affects: string[];
  mantuaDid: string[];
  link: string;
  createdMs: number;
  deliverAfterMs: number;
  /** "bundled": joined a recent alert on the same game, shown in-app only. */
  mode: "new" | "bundled";
}
export interface Prior {
  eventId: string;
  severity: Severity;
  gameIds: string[];
  createdMs: number;
}

const RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2 };
const top = (xs: Severity[]): Severity => xs.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), "low");

/**
 * @param userId who the alerts are for
 * @param events this run's classified events (new versions)
 * @param did what Mantua did for each event id (routing outcomes, in words)
 * @param affects what each event id affects (games, contracts, positions), in words
 * @param prior alerts already made in the last day, by event
 * @param s the user's settings
 * @param now unix ms
 */
export function buildAlerts(
  userId: string,
  events: readonly MonitoredEvent[],
  did: ReadonlyMap<string, string[]>,
  affects: ReadonlyMap<string, string[]>,
  prior: readonly Prior[],
  s: AlertSettings,
  now: number,
): Alert[] {
  const fresh = events.filter((e) => {
    if (e.severity === "low") return false;
    const before = prior.filter((p) => p.eventId === e.id);
    return before.length === 0 || before.every((p) => RANK[e.severity] > RANK[p.severity]);
  });
  const groups = new Map<string, MonitoredEvent[]>();
  for (const e of fresh) {
    const k = [...e.entities.gameIds].sort().join(",");
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const lastHour = prior.filter((p) => p.createdMs > now - 3_600_000);
  let sent = new Set(lastHour.map((p) => p.createdMs)).size;
  return [...groups.values()].map((es) => {
    const priority = top(es.map((e) => e.severity));
    const gameIds = [...new Set(es.flatMap((e) => e.entities.gameIds))].sort();
    const recent = prior.some(
      (p) =>
        p.gameIds.some((g) => gameIds.includes(g)) && p.createdMs > now - s.bundleMinutes * 60_000,
    );
    const quiet = quietUntil(now, s.quietHours);
    const capped = sent >= s.maxPerHour;
    const hold = priority === "high" ? null : (quiet ?? (capped ? now + 3_600_000 : null));
    if (hold === null) sent += 1;
    return {
      userId,
      priority,
      gameIds,
      eventIds: es.map((e) => e.id),
      title: `${priority === "high" ? "High" : "Medium"} priority: ${es.length === 1 ? (es[0]?.summary ?? "") : `${String(es.length)} events on ${gameIds.join(", ")}`}`,
      happened: es.map((e) => e.summary),
      affects: [
        ...new Set(
          es.flatMap((e) => affects.get(e.id) ?? [`games ${e.entities.gameIds.join(", ")}`]),
        ),
      ],
      mantuaDid: [...new Set(es.flatMap((e) => did.get(e.id) ?? ["logged the event"]))],
      link: `/ops/events?event=${es[0]?.id ?? ""}`,
      createdMs: now,
      deliverAfterMs: hold ?? now,
      mode: recent && priority !== "high" ? "bundled" : "new",
    };
  });
}
