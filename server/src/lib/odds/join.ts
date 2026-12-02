/**
 * Task 001 (D-152) — the sample join: Mantua's reconstructed forecasts
 * beside the consensus the market held at the same moment.
 *
 * For each forecast with an outcome, the market side is the consensus
 * available `offsetMs` before kickoff (one hour, D-128's primary cutoff)
 * through the same as_of rule the backtests use, plus the closing row.
 * Reports both sides' Brier and log loss, the paired per-game Brier
 * difference (model − market) with a normal 95% interval, the mean
 * absolute probability gap and how often both favour the same team. Pure.
 */

import { scoreSet, type ScoreSet } from "../forecast/scoring.ts";
import { closingConsensus, consensusAsOf, type AsOfRow } from "./as-of.ts";
import { lossBrier } from "../calibration/scores.ts";

export interface JoinForecast {
  id: string;
  /** Kickoff, unix ms. */
  startsAt: number;
  homeProbabilityBps: number;
  outcome: 0 | 1 | null;
}

export interface JoinRow extends AsOfRow {
  homeProb: number;
}

export interface JoinResult {
  paired: number;
  unpaired: number;
  model: ScoreSet;
  /** Consensus at kickoff − offset. */
  market: ScoreSet;
  closing: ScoreSet;
  pairedBrierDiff: { mean: number; ci95: [number, number] } | null;
  meanAbsGap: number | null;
  sameFavourite: number;
}

/**
 * @param forecasts Mantua's forecasts (the replay's rows)
 * @param rowsByGame consensus rows per canonical game id
 * @param offsetMs how long before kickoff the market side is read (default 1 h)
 */
export function joinWithConsensus(
  forecasts: readonly JoinForecast[],
  rowsByGame: ReadonlyMap<string, readonly JoinRow[]>,
  offsetMs = 3_600_000,
): JoinResult {
  const model: { p: number; y: 0 | 1 }[] = [];
  const market: { p: number; y: 0 | 1 }[] = [];
  const closing: { p: number; y: 0 | 1 }[] = [];
  const diffs: number[] = [];
  const gaps: number[] = [];
  let same = 0;
  let unpaired = 0;
  for (const f of forecasts) {
    const rows = rowsByGame.get(f.id) ?? [];
    const at = consensusAsOf(rows, f.startsAt - offsetMs);
    const close = closingConsensus(rows);
    if (f.outcome === null || !at || !close) {
      unpaired += 1;
      continue;
    }
    const p = f.homeProbabilityBps / 10_000;
    model.push({ p, y: f.outcome });
    market.push({ p: at.homeProb, y: f.outcome });
    closing.push({ p: close.homeProb, y: f.outcome });
    diffs.push(lossBrier(p, f.outcome) - lossBrier(at.homeProb, f.outcome));
    gaps.push(Math.abs(p - at.homeProb));
    if (p !== 0.5 && at.homeProb !== 0.5 && p > 0.5 === at.homeProb > 0.5) same += 1;
  }
  const n = diffs.length;
  let pairedBrierDiff: JoinResult["pairedBrierDiff"] = null;
  if (n > 0) {
    const mean = diffs.reduce((s, x) => s + x, 0) / n;
    const sd = Math.sqrt(diffs.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, n - 1));
    const half = (1.96 * sd) / Math.sqrt(n);
    pairedBrierDiff = { mean, ci95: [mean - half, mean + half] };
  }
  return {
    paired: n,
    unpaired,
    model: scoreSet(model),
    market: scoreSet(market),
    closing: scoreSet(closing),
    pairedBrierDiff,
    meanAbsGap: n > 0 ? gaps.reduce((s, x) => s + x, 0) / n : null,
    sameFavourite: same,
  };
}
