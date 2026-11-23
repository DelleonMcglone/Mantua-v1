/**
 * Task 026 — the report's files beside the markdown: CSV exports of its
 * tables and the underwater chart as SVG. Each CSV begins with a line
 * naming the report, the account type and the run it came from. Pure.
 */

import { num } from "../pnl/dec.ts";
import type { Drawdowns } from "./drawdown.ts";
import type { forwardRisk } from "./forward.ts";
import type { RiskStatus } from "./status.ts";

const cell = (v: string | number | null | boolean): string => {
  const s = v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (head: string, cols: string[], rows: (string | number | null | boolean)[][]) =>
  [head, cols.join(","), ...rows.map((r) => r.map(cell).join(","))].join("\n") + "\n";
const iso = (t: number | null): string | null => (t === null ? null : new Date(t).toISOString());

/** @param head the first line @param s the risk status */
export const limitsCsv = (head: string, s: RiskStatus) =>
  csv(
    head,
    ["limit", "scope", "used_usd", "limit_usd", "share", "status", "contracts"],
    s.limits.map((l) => [
      l.limit,
      l.scope,
      l.usedUsd,
      l.limitUsd,
      l.share,
      l.status,
      l.contracts.join(" "),
    ]),
  );

/** @param head the first line @param d the drawdowns */
export const drawdownsCsv = (head: string, d: Drawdowns) =>
  csv(
    head,
    [
      "peak_at",
      "low_at",
      "recovered_at",
      "depth_pct",
      "depth_usd",
      "length_days",
      "days_to_recover",
    ],
    d.episodes.map((e) => [
      iso(e.peakAt),
      iso(e.troughAt),
      iso(e.recoveredAt),
      e.depthPct,
      num(e.depthUsd),
      e.lengthDays,
      e.daysToRecover,
    ]),
  );

/** @param head the first line @param d the drawdowns */
export const underwaterCsv = (head: string, d: Drawdowns) =>
  csv(
    head,
    ["day", "drawdown_pct", "drawdown_usd", "stale"],
    d.underwater.map((u) => [iso(u.t), u.pct, num(u.usd), u.stale]),
  );

/** @param head the first line @param rows the forward simulation's table */
export const forwardCsv = (head: string, rows: readonly ReturnType<typeof forwardRisk>[]) =>
  csv(
    head,
    [
      "scenario",
      "kelly_fraction",
      "expected_max_drawdown",
      ...(rows.at(0)?.byLevel.map((l) => `p_drawdown_${String(l.level * 100)}pct`) ?? []),
      "p_below_floor",
      "median_final_equity",
    ],
    rows.map((r) => [
      r.stress,
      r.kellyFraction,
      r.expectedMaxDrawdown,
      ...r.byLevel.map((l) => l.probability),
      r.probabilityBelowFloor,
      r.medianFinalEquity,
    ]),
  );

/** The underwater chart: drawdown over time, 0 at the top. */
export function underwaterSvg(d: Drawdowns, title: string): string {
  const [w, h, pad] = [640, 180, 30];
  const pts = d.underwater;
  const low = Math.min(-0.01, ...pts.map((p) => p.pct));
  const x = (k: number) => pad + (pts.length > 1 ? (k / (pts.length - 1)) * (w - 2 * pad) : 0);
  const y = (v: number) => pad + (v / low) * (h - 2 * pad);
  const line = pts.map((p, k) => `${x(k).toFixed(1)},${y(p.pct).toFixed(1)}`).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(w)} ${String(h)}" role="img" aria-label="${title}">
<rect width="100%" height="100%" fill="#fff"/>
<text x="${String(pad)}" y="18" font-family="sans-serif" font-size="12">${title}</text>
<line x1="${String(pad)}" y1="${String(pad)}" x2="${String(w - pad)}" y2="${String(pad)}" stroke="#999"/>
<text x="4" y="${String(pad + 4)}" font-family="sans-serif" font-size="10">0%</text>
<text x="4" y="${String(h - pad + 4)}" font-family="sans-serif" font-size="10">${(low * 100).toFixed(1)}%</text>
${pts.length > 1 ? `<polyline fill="none" stroke="#b33" stroke-width="1.5" points="${line}"/>` : `<text x="${String(pad)}" y="${String(h / 2)}" font-family="sans-serif" font-size="12">No equity history yet.</text>`}
</svg>
`;
}
