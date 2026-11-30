/**
 * Task 010 — the statistics of one candidate at one decision time, from
 * its aligned rows: paired per-game log-loss differences (candidate −
 * production, candidate − market, production − market) with seeded
 * bootstrap intervals, coverage of the production model's games, closing
 * line value toward the candidate, the market-favourite 80+ band bias of
 * each model, and calibration over the most recent games. Pure.
 */

import { bootstrapMeanCi, type MeanCi } from "../calibration/bootstrap.ts";
import { calibrationFit } from "../calibration/logistic.ts";
import { calibrationErrors, reliabilityBins } from "../calibration/reliability.ts";
import { lossLog } from "../calibration/scores.ts";
import { toLogit } from "../synthesis/terms.ts";
import type { AlignedRow } from "./aligned.ts";

export interface Opts {
  seed: number;
  resamples: number;
}

type Key = "cand" | "prod" | "market";

/** Paired log-loss difference a − b over games where both and the outcome exist. */
export function pairedLoss(
  rows: readonly AlignedRow[],
  a: Key,
  b: Key,
  o: Opts,
): (MeanCi & { n: number }) | null {
  const d = rows.flatMap((r) =>
    r.y === null || r[a] === null || r[b] === null ? [] : [lossLog(r[a], r.y) - lossLog(r[b], r.y)],
  );
  const ci = bootstrapMeanCi(d, o);
  return ci ? { ...ci, n: d.length } : null;
}

/** Share of the production model's forecast games the candidate also forecast. */
export function coverage(rows: readonly AlignedRow[]): number | null {
  const prod = rows.filter((r) => r.prod !== null);
  return prod.length ? prod.filter((r) => r.cand !== null).length / prod.length : null;
}

/** Mean of the market's move from the decision time to the close, signed toward the candidate (log-odds). */
export function clv(rows: readonly AlignedRow[], o: Opts): (MeanCi & { n: number }) | null {
  const d = rows.flatMap((r) =>
    r.cand === null || r.market === null || r.close === null || r.cand === r.market
      ? []
      : [(toLogit(r.close) - toLogit(r.market)) * Math.sign(toLogit(r.cand) - toLogit(r.market))],
  );
  const ci = bootstrapMeanCi(d, o);
  return ci ? { ...ci, n: d.length } : null;
}

/** Mean forecast − outcome on games the market made an 80%+ favourite (either side), for one model. */
export function favouriteBias(
  rows: readonly AlignedRow[],
  k: "cand" | "prod",
  o: Opts,
): MeanCi | null {
  const d = rows.flatMap((r) => {
    if (r.y === null || r.market === null || r[k] === null) return [];
    if (r.market >= 0.8) return [r[k] - r.y];
    if (r.market <= 0.2) return [1 - r[k] - (1 - r.y)];
    return [];
  });
  return bootstrapMeanCi(d, o);
}

/**
 * Mean model − market forecast for the favourite on games the market made
 * an 80%+ favourite: how far below (negative) or above the sportsbook the
 * model rates them. Needs no outcome, so it is far less noisy than the bias.
 */
export function favouriteGap(
  rows: readonly AlignedRow[],
  k: "cand" | "prod",
  o: Opts,
): MeanCi | null {
  const d = rows.flatMap((r) => {
    const f = r[k];
    if (r.market === null || f === null) return [];
    if (r.market >= 0.8) return [f - r.market];
    if (r.market <= 0.2) return [r.market - f];
    return [];
  });
  return bootstrapMeanCi(d, o);
}

/** Calibration slope (with its interval) and ECE of a model over its last `n` scored games. */
export function recentCalibration(rows: readonly AlignedRow[], k: "cand" | "prod", n: number) {
  const pairs = rows
    .filter((r) => r.y !== null && r[k] !== null)
    .sort((a, b) => a.kickoffMs - b.kickoffMs)
    .slice(-n)
    .map((r) => ({ p: r[k] as number, y: r.y as 0 | 1 }));
  const fit = calibrationFit(pairs);
  return {
    n: pairs.length,
    slope: fit?.slope ?? null,
    slopeCi: fit?.slopeCi ?? null,
    ece: pairs.length ? calibrationErrors(reliabilityBins(pairs, "fixed", 10)).ece : null,
  };
}

/**
 * True when the rows hold a whole season for the candidate: a forecast for
 * a September game (week 1) and for a February game (the Super Bowl) of the
 * same season, judged by kickoff date (works for every game-id format).
 */
export function fullSeason(rows: readonly AlignedRow[]): boolean {
  const months = new Map<number, Set<number>>();
  for (const r of rows) {
    if (r.cand === null || !r.kickoffMs) continue;
    const d = new Date(r.kickoffMs);
    const season = d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
    const m = months.get(season) ?? new Set<number>();
    m.add(d.getUTCMonth());
    months.set(season, m);
  }
  return [...months.values()].some((m) => m.has(8) && m.has(1));
}
