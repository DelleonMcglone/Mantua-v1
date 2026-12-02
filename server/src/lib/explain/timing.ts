/**
 * Task 009 — how the market moved between two times, from the Task 001
 * consensus snapshots: the start is the consensus as of `fromMs`, the end
 * the consensus as of `toMs`; the net move is in log-odds, and the largest
 * moves up and down inside the window are kept, because the market can
 * move both ways. Only pre-kickoff snapshots count. Pure.
 */

import type { ConsensusPoint } from "../benchmark/market-forecaster.ts";
import { consensusAsOf } from "../odds/as-of.ts";
import { toLogit } from "../synthesis/terms.ts";

export interface MarketMove {
  fromLogit: number;
  toLogit: number;
  net: number;
  /** Largest rise and fall from the start inside the window (log-odds). */
  maxUp: number;
  maxDown: number;
  fromMs: number;
  toMs: number;
  /** Snapshots inside (fromMs, toMs]. */
  points: number;
}

/** @returns the move, or null without a snapshot at or before `fromMs` */
export function marketMove(
  points: readonly ConsensusPoint[],
  fromMs: number,
  toMs: number,
): MarketMove | null {
  const start = consensusAsOf(points, fromMs);
  const end = consensusAsOf(points, toMs);
  if (!start || !end) return null;
  const from = toLogit(start.homeProb);
  const inside = points.filter(
    (p) => p.asOfMs > fromMs && p.asOfMs <= toMs && p.asOfMs < p.kickoffMs,
  );
  const moves = inside.map((p) => toLogit(p.homeProb) - from);
  return {
    fromLogit: from,
    toLogit: toLogit(end.homeProb),
    net: toLogit(end.homeProb) - from,
    maxUp: Math.max(0, ...moves),
    maxDown: Math.min(0, ...moves),
    fromMs,
    toMs,
    points: inside.length,
  };
}
