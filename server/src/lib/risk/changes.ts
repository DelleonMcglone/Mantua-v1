/**
 * Task 026 — which changes between two policy versions loosen a limit.
 * Loosening: a higher limit, a limit removed (set to null), a higher
 * warning level, a higher bad-week percentile, a lower capital floor or
 * one removed, a later drawdown level, a drawdown response removed or
 * made weaker (stop > investigate > reduce Kelly), or a larger Kelly
 * multiplier. Anything else is tightening, or no change. Pure.
 */

import type { DrawdownResponse, Limits } from "./policy.ts";

const STRENGTH: Readonly<Record<DrawdownResponse["response"], number>> = {
  reduce_kelly: 1,
  require_investigate: 2,
  stop_actionable: 3,
};

/** A limit where higher (or none) is looser. */
const looserCap = (a: number | null, b: number | null): boolean =>
  a !== null && (b === null || b > a);

/**
 * @param a the version before
 * @param b the new version
 * @returns the names of every limit the new version loosens
 */
export function looseningsOf(a: Limits, b: Limits): string[] {
  const out: string[] = [];
  const caps = [
    "maxPctPerPosition",
    "maxPctPerGame",
    "maxPctPerTeam",
    "maxPctPerDay",
    "maxPctPerWeek",
    "maxPctNflExposure",
    "maxPctPerFactor",
    "maxPctPerSignal",
    "maxPctPerVenue",
    "maxPctPerSettlementSource",
    "weeklyRiskBudgetPct",
    "maxLossPctPerDay",
    "maxLossPctPerWeek",
    "maxLossPctPerSeason",
    "warnLevel",
    "badWeekPercentile",
    "drawdownListThreshold",
    "totalKellyBudget",
    "maxKellyStake",
  ] as const;
  for (const k of caps) if (looserCap(a[k], b[k])) out.push(k);
  for (const k of ["factor", "signal", "team", "venue"] as const)
    if (looserCap(a.concentration[k], b.concentration[k])) out.push(`concentration.${k}`);
  if (
    a.capitalFloorUsd !== null &&
    (b.capitalFloorUsd === null || b.capitalFloorUsd < a.capitalFloorUsd)
  )
    out.push("capitalFloorUsd");
  for (const r of a.drawdownResponses) {
    // the response kept for this level, or the strongest one at or before it
    const kept = b.drawdownResponses
      .filter((x) => x.level <= r.level + 1e-12)
      .sort((x, y) => STRENGTH[y.response] - STRENGTH[x.response])
      .at(0);
    if (!kept || STRENGTH[kept.response] < STRENGTH[r.response])
      out.push(`drawdown response at ${String(r.level * 100)}%`);
    else if (
      r.response === "reduce_kelly" &&
      kept.response === "reduce_kelly" &&
      (kept.kellyMultiplier ?? 1) > (r.kellyMultiplier ?? 1)
    )
      out.push(`Kelly multiplier at ${String(r.level * 100)}%`);
  }
  return out;
}
