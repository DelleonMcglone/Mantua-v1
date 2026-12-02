/**
 * Task 083 (Phase 3) — a historical trade simulation, executable quotes
 * only. Every assumption is a parameter and is printed with the result.
 *
 * A record qualifies when its forecast-time reference was a Mantua POOL
 * price (the sportsbook line is never executable), the game settled
 * pregame, and the model's edge over the all-in cost per contract clears
 * the threshold. Task 094 (roadmap P1.4) replaced the flat slippage
 * charge with the pool's own curve: the hook takes `rate × (1 − p)` of the
 * gross USDC input (D-105), and the net input moves a full-range
 * constant-product pool with value depth D = 2·L·√p from p to p·(1 + 2s)²
 * where s = net / D, so the contracts received cost p·(1 + 2s) on average
 * (derivation in docs/audits/2026-11-04-trade-simulator-audit.md). A
 * winning YES pays 1 USDC; a void pays 0.50. Stake is flat and far below
 * the hook's per-swap cap floor. Nothing here was ever executed: it is a
 * simulation of what the ledger's forecasts would have done at the prices
 * on file. Pure.
 */

import type { ScoredRecord } from "./scoring.ts";

export interface SimAssumptions {
  stakeUsdc: number;
  /** Hook fee rate on the gross input, bps, before the (1 − p) shaping. 70 is the hook's ceiling (RiskPolicy.MAX_RATE). */
  feeRateBps: number;
  /** Minimum model edge over the all-in cost per contract (fill plus fee), bps. */
  edgeThresholdBps: number;
  /** How the fill is priced; versioned so a change to the curve is visible as one. */
  fillModel: "constant-product-full-range-v1";
  /** Skip when depth (2·L·√p, the value of the full-range position) is unknown or below this. */
  minLiquidityUsdc: number;
}

export const DEFAULT_SIM: SimAssumptions = {
  stakeUsdc: 25,
  feeRateBps: 70,
  edgeThresholdBps: 500,
  fillModel: "constant-product-full-range-v1",
  minLiquidityUsdc: 500,
};

/**
 * Pure: a USDC buy of `netUsdc` (after the hook's fee) into a full-range
 * constant-product pool priced at `poolBps` with value depth `depthUsdc`.
 * Average fill price p·(1 + 2s), end price p·(1 + 2s)², contracts
 * net / (p·(1 + 2s)). The curve is symmetric in the token ordering.
 */
export function curveFill(
  netUsdc: number,
  poolBps: number,
  depthUsdc: number,
): { avgFillBps: number; endPriceBps: number; contracts: number } {
  const p = poolBps / 10_000;
  const s = netUsdc / depthUsdc;
  const avg = p * (1 + 2 * s);
  return {
    avgFillBps: Math.round(avg * 10_000),
    endPriceBps: Math.min(10_000, Math.round(p * (1 + 2 * s) ** 2 * 10_000)),
    contracts: avg > 0 ? netUsdc / avg : 0,
  };
}

export interface SimTrade {
  providerEventId: string;
  eventStartsAt: Date;
  side: "own" | "other";
  modelBps: number;
  poolBps: number;
  /** Average fill price along the curve, bps. */
  fillBps: number;
  /** All-in cost per contract (stake / contracts), bps — what the edge is measured against. */
  costBps: number;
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
    // The other side is priced as the complement of this market's pool; the
    // opposing market has its own pool, which may differ (see the audit).
    const poolBps = own ? r.referencePoolBps : 10_000 - r.referencePoolBps;
    // D-105: the hook takes rate × (1 − p) of the gross input at the pre-trade price.
    const feeUsdc = (a.stakeUsdc * a.feeRateBps * (1 - poolBps / 10_000)) / 10_000;
    const fill = curveFill(a.stakeUsdc - feeUsdc, poolBps, r.liquidityUsdc);
    const costBps =
      fill.contracts > 0 ? Math.round((a.stakeUsdc / fill.contracts) * 10_000) : 10_000;
    const edge = modelBps - costBps;
    if (edge < a.edgeThresholdBps) {
      skipped.noEdge += 1;
      continue;
    }
    if (r.outcome === null && !r.voided) {
      skipped.unsettled += 1;
      continue;
    }
    const fillBps = fill.avgFillBps;
    const won = r.voided ? null : own ? r.outcome === 1 : r.outcome === 0;
    const contracts = fill.contracts;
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
      costBps,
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
  const edges = trades.map((t) => t.modelBps - t.costBps);
  return {
    report: {
      assumptions: a,
      disclaimer:
        "Historical simulation at the pool prices the ledger recorded; flat stake; the hook's ceiling fee on the gross input and a full-range constant-product fill at the recorded depth; the other side priced as the complement of this market's pool; no trade here was executed and nothing implies a future return.",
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
