/**
 * Task 083 (Phase 3) — a historical trade simulation, executable quotes
 * only. Every assumption is a parameter and is printed with the result.
 *
 * A record qualifies when its forecast-time reference was a Mantua POOL
 * price (the sportsbook line is never executable), the game settled
 * pregame, and the model's edge on the selected side clears the threshold
 * after the fee. The fill is the pool price plus a slippage charge
 * proportional to stake / depth, the fee is the hook's rate shaped by
 * (1 − p) as `market-fee.ts` does, and a winning YES pays 1 USDC. Stake
 * is flat. Nothing here was ever executed: it is a simulation of what the
 * ledger's forecasts would have done at the prices on file. Pure.
 */

import type { ScoredRecord } from "./scoring.ts";

export interface SimAssumptions {
  stakeUsdc: number;
  /** Hook fee rate on notional, bps, before the (1 − p) shaping. */
  feeRateBps: number;
  /** Minimum model edge over the pool price after fee, bps. */
  edgeThresholdBps: number;
  /** Price impact per unit of stake/depth, in probability points (0.5 = half the stake share). */
  slippageFactor: number;
  /** Skip when depth is unknown or below this. */
  minLiquidityUsdc: number;
}

export const DEFAULT_SIM: SimAssumptions = {
  stakeUsdc: 25,
  feeRateBps: 70,
  edgeThresholdBps: 500,
  slippageFactor: 0.5,
  minLiquidityUsdc: 500,
};

export interface SimTrade {
  providerEventId: string;
  eventStartsAt: Date;
  side: "own" | "other";
  modelBps: number;
  poolBps: number;
  fillBps: number;
  feeUsdc: number;
  stakeUsdc: number;
  pnlUsdc: number | null;
  won: boolean | null;
}

export interface SimReport {
  assumptions: SimAssumptions;
  disclaimer: string;
  candidates: number;
  skipped: { noPoolQuote: number; thinOrUnknownDepth: number; noEdge: number; unsettled: number };
  trades: number;
  decided: number;
  wins: number;
  stakedUsdc: number;
  pnlUsdc: number;
  roi: number | null;
  maxDrawdownUsdc: number;
  meanEdgeBps: number | null;
}

export function simulateTrades(
  records: readonly ScoredRecord[],
  a: SimAssumptions = DEFAULT_SIM,
): { report: SimReport; trades: SimTrade[] } {
  const skipped = { noPoolQuote: 0, thinOrUnknownDepth: 0, noEdge: 0, unsettled: 0 };
  const trades: SimTrade[] = [];
  const sorted = [...records].sort((x, y) => x.eventStartsAt.getTime() - y.eventStartsAt.getTime());
  for (const r of sorted) {
    if (r.afterKickoff) continue;
    if (r.referencePoolBps === null) {
      skipped.noPoolQuote += 1;
      continue;
    }
    if (r.liquidityUsdc === null || r.liquidityUsdc < a.minLiquidityUsdc) {
      skipped.thinOrUnknownDepth += 1;
      continue;
    }
    const own = r.agentBps >= r.referencePoolBps;
    const modelBps = own ? r.agentBps : 10_000 - r.agentBps;
    const poolBps = own ? r.referencePoolBps : 10_000 - r.referencePoolBps;
    const impact = Math.round((a.stakeUsdc / r.liquidityUsdc) * a.slippageFactor * 10_000);
    const fillBps = Math.min(9_900, poolBps + impact);
    const feeBps = Math.round(a.feeRateBps * (1 - fillBps / 10_000));
    const edge = modelBps - fillBps - feeBps;
    if (edge < a.edgeThresholdBps) {
      skipped.noEdge += 1;
      continue;
    }
    if (r.outcome === null && !r.voided) {
      skipped.unsettled += 1;
      continue;
    }
    const feeUsdc = (a.stakeUsdc * feeBps) / 10_000;
    const won = r.voided ? null : own ? r.outcome === 1 : r.outcome === 0;
    const contracts = (a.stakeUsdc - feeUsdc) / (fillBps / 10_000);
    // A void settles every token at 0.50 USDC.
    const pnlUsdc =
      won === null ? contracts * 0.5 - a.stakeUsdc : won ? contracts - a.stakeUsdc : -a.stakeUsdc;
    trades.push({
      providerEventId: r.providerEventId,
      eventStartsAt: r.eventStartsAt,
      side: own ? "own" : "other",
      modelBps,
      poolBps,
      fillBps,
      feeUsdc,
      stakeUsdc: a.stakeUsdc,
      pnlUsdc,
      won,
    });
  }
  let equity = 0;
  let peak = 0;
  let maxDd = 0;
  for (const t of trades) {
    equity += t.pnlUsdc ?? 0;
    peak = Math.max(peak, equity);
    maxDd = Math.max(maxDd, peak - equity);
  }
  const decided = trades.filter((t) => t.won !== null);
  const staked = trades.length * a.stakeUsdc;
  const pnl = trades.reduce((s, t) => s + (t.pnlUsdc ?? 0), 0);
  const edges = trades.map((t) => t.modelBps - t.fillBps);
  return {
    report: {
      assumptions: a,
      disclaimer:
        "Historical simulation at the pool prices the ledger recorded; flat stake; fee and slippage as stated; no trade here was executed and nothing implies a future return.",
      candidates: records.length,
      skipped,
      trades: trades.length,
      decided: decided.length,
      wins: decided.filter((t) => t.won).length,
      stakedUsdc: staked,
      pnlUsdc: Math.round(pnl * 100) / 100,
      roi: staked === 0 ? null : pnl / staked,
      maxDrawdownUsdc: Math.round(maxDd * 100) / 100,
      meanEdgeBps: edges.length
        ? Math.round(edges.reduce((s, x) => s + x, 0) / edges.length)
        : null,
    },
    trades,
  };
}
