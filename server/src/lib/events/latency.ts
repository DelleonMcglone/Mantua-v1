/**
 * Task 031 — detection latency, per run and live. For each new event
 * (version 1): minutes from the source's publication to detection, by the
 * stream of its first signal; for each alert: minutes from detection to
 * the alert being deliverable. The run is "behind" when any stream's 95th
 * percentile exceeds its target; the monitor is "stalled" when no run has
 * finished for `behindAfterMinutes` while it is switched on. Pure.
 */

import type { Alert } from "./alerts.ts";
import type { MonitorSettings } from "./settings.ts";
import type { Logged } from "./store.ts";

export interface StreamLatency {
  n: number;
  p50: number | null;
  p95: number | null;
  targetMinutes: number;
}
export type Latency = Record<"news" | "status" | "market" | "alert", StreamLatency> & {
  behind: string[];
};

const pct = (xs: number[], q: number): number | null => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] ?? null) : null;
};
const min = (ms: number) => Math.round((ms / 60_000) * 10) / 10;

/**
 * @param events this run's new events and versions
 * @param alerts this run's alerts
 * @param s the monitor settings
 */
export function runLatency(
  events: readonly Logged[],
  alerts: readonly Alert[],
  s: MonitorSettings,
): Latency {
  const fresh = events.filter((e) => e.version === 1);
  const by = (stream: string) =>
    fresh
      .filter((e) => e.signals.at(0)?.stream === stream)
      .map((e) => min(e.detectedMs - e.publishedMs));
  const detectedOf = new Map(events.map((e) => [e.id, e.detectedMs]));
  const alertLag = alerts.map((a) =>
    min(a.deliverAfterMs - Math.min(...a.eventIds.map((id) => detectedOf.get(id) ?? a.createdMs))),
  );
  const of = (xs: number[], target: number): StreamLatency => ({
    n: xs.length,
    p50: pct(xs, 0.5),
    p95: pct(xs, 0.95),
    targetMinutes: target,
  });
  const t = s.latencyTargetMinutes;
  const out = {
    news: of(by("news"), t.news),
    status: of(by("status"), t.status),
    market: of(by("market"), t.market),
    alert: of(
      alertLag.filter((x) => x >= 0 && x < 600),
      t.alert,
    ),
  };
  const behind = Object.entries(out).flatMap(([k, v]) =>
    v.p95 !== null && v.p95 > v.targetMinutes
      ? [`${k}: 95th percentile ${String(v.p95)} min, target ${String(v.targetMinutes)}`]
      : [],
  );
  return { ...out, behind };
}

/**
 * @param lastRunEndMs when the last run finished, or null before the first
 * @param now unix ms
 * @param s the monitor settings
 * @returns why the monitor has fallen behind, or null when it has not
 */
export function stalled(
  lastRunEndMs: number | null,
  now: number,
  s: MonitorSettings,
): string | null {
  if (lastRunEndMs === null) return null;
  const gap = now - lastRunEndMs;
  return gap > s.behindAfterMinutes * 60_000
    ? `no event monitor run for ${String(Math.round(gap / 60_000))} minutes (limit ${String(s.behindAfterMinutes)})`
    : null;
}

/**
 * @param reasons why detection is behind
 * @param now unix ms
 * @returns the operator's high-priority alert that event detection has fallen behind
 */
export function behindAlert(reasons: readonly string[], now: number): Alert {
  return {
    userId: "operator",
    priority: "high",
    gameIds: [],
    eventIds: [],
    title: "High priority: event detection is falling behind",
    happened: [...reasons],
    affects: ["every game the monitor watches"],
    mantuaDid: ["recorded the run as behind; check the event-monitoring workflow"],
    link: "/ops/events",
    createdMs: now,
    deliverAfterMs: now,
    mode: "new",
  };
}
