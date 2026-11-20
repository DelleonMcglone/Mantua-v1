/**
 * Task 008 — the evidence flag's out-of-sample record. On the games where
 * the flag was true: the hit rate (the outcome fell on the side the
 * synthesis moved away from the market) and the paired log-loss
 * difference, synthesis minus market (negative: the synthesis was
 * better), each with a seeded bootstrap interval. Nothing flagged gives
 * nulls, never a made-up record. Pure.
 */

import { bootstrapMeanCi, type MeanCi } from "../calibration/bootstrap.ts";
import { lossLog } from "../calibration/scores.ts";

export interface FlagRow {
  p: number;
  market: number;
  y: 0 | 1;
  flag: boolean;
}

export interface FlagRecord {
  total: number;
  flagged: number;
  hitRate: MeanCi | null;
  lossDiff: MeanCi | null;
}

export function flagRecord(
  rows: readonly FlagRow[],
  opts: { seed: number; resamples: number },
): FlagRecord {
  const f = rows.filter((r) => r.flag);
  const hits = f.map((r) => ((r.p > r.market ? r.y === 1 : r.y === 0) ? 1 : 0));
  const diffs = f.map((r) => lossLog(r.p, r.y) - lossLog(r.market, r.y));
  return {
    total: rows.length,
    flagged: f.length,
    hitRate: bootstrapMeanCi(hits, opts),
    lossDiff: bootstrapMeanCi(diffs, opts),
  };
}
