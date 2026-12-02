/**
 * Task 031 — the operator's events page: its path and the shapes the
 * events API returns. Pure.
 */

export const EVENTS_PATH = "/ops/events";
export const isEventsPath = (pathname: string): boolean =>
  pathname.replace(/\/+$/, "") === EVENTS_PATH;

export interface EventRow {
  id: string;
  version: number;
  type: string;
  severity: "high" | "medium" | "low";
  rule: string;
  summary: string;
  gameIds: string[];
  at: string;
  detectedAt: string;
  sources: string[];
  reaction: { movePoints: number | null; judgement: string };
  actions: { kind: string; target: string; said: string }[];
}
export interface AlertRow {
  id: number;
  priority: "high" | "medium" | "low";
  title: string;
  happened: string[];
  affects: string[];
  mantuaDid: string[];
  link: string;
  mode: string;
  createdAt: string;
  deliverAfter: string;
  deliveries: { channel: string; outcome: string; detail: string }[];
}
export interface RunRow {
  at: string;
  status: string;
  detail: string;
  latency: Record<
    string,
    { n: number; p50: number | null; p95: number | null; targetMinutes: number }
  >;
}
export interface EventsView {
  events: EventRow[];
  alerts: AlertRow[];
  runs: RunRow[];
}

const TYPE: Record<string, string> = {
  injury_status: "Injury or status",
  lineup: "Lineup",
  market_move: "Market move",
  unexplained_move: "Unexplained market move",
  venue_issue: "Venue issue",
};
/** @returns the event type in words */
export const typeLabel = (t: string): string => TYPE[t] ?? t;

/** @returns "12:04 UTC, 29 Nov" from an ISO time */
export const when = (iso: string): string => {
  const d = new Date(iso);
  return `${d.toISOString().slice(11, 16)} UTC, ${String(d.getUTCDate())} ${d.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}`;
};

/** @returns the run's latency in one line: each stream's 95th percentile against its target */
export const latencyLine = (r: RunRow): string =>
  Object.entries(r.latency)
    .filter(([k, v]) => k !== "behind" && typeof v === "object" && v.n > 0)
    .map(([k, v]) => `${k} ${String(v.p95)} min (target ${String(v.targetMinutes)})`)
    .join(", ") || "no new events";
