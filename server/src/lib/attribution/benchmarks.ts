/**
 * Task 025 — benchmarks, as cumulative P&L over time beside the trades'.
 *
 *   market only    the trades as if the market were right: expected P&L
 *                  zero before costs, so each trade is worth minus its
 *                  predicted costs. Anything above it is edge or luck.
 *   flat stake     the same trades at Task 018's flat stake
 *   all Actionable every Actionable call at its recommended size, at its
 *                  own price (Task 020's scored calls)
 *
 * Each series is cumulative, in time order. Pure.
 */

import type { ScoredCall } from "../trade-quality/track.ts";
import { micro, mul, num, ZERO } from "../pnl/dec.ts";
import { perContract, sizing } from "./decisions.ts";
import type { Trade } from "./types.ts";

const cumulative = (xs: readonly { at: number; value: number }[]) => {
  let run = 0;
  return [...xs]
    .sort((a, b) => a.at - b.at)
    .map((x) => {
      run += x.value;
      return { at: x.at, cumulative: Math.round(run * 1e6) / 1e6 };
    });
};

/** The predicted costs of a trade (Task 016's fees and Task 017's execution at the decision), per contract × quantity. */
export function predictedCosts(t: Trade) {
  const e = t.entry;
  if (!e || e.effectivePrice === null || e.mid === null) return ZERO;
  return mul(micro(e.effectivePrice) - micro(e.mid), t.quantity);
}

/**
 * @param trades the trades
 * @param calls Task 020's scored calls of the period
 * @param capitalUsd the capital a flat stake is a share of
 */
export function benchmarks(
  trades: readonly Trade[],
  calls: readonly ScoredCall[],
  capitalUsd: number,
) {
  const flat = new Map(sizing(trades, capitalUsd).rows.map((r) => [r.id, r]));
  return {
    trades: cumulative(trades.map((t) => ({ at: t.closedAt, value: num(t.parts.total) }))),
    marketOnly: cumulative(trades.map((t) => ({ at: t.closedAt, value: -num(predictedCosts(t)) }))),
    flatStake: cumulative(
      trades.map((t) => ({
        at: t.closedAt,
        value: num(mul(micro(flat.get(t.id)?.flat ?? num(t.quantity)), perContract(t))),
      })),
    ),
    allActionable: cumulative(
      calls
        .filter((c) => c.call === "Actionable" && c.realized !== null && c.contracts !== undefined)
        .map((c) => ({ at: c.at ?? 0, value: (c.realized ?? 0) * (c.contracts ?? 0) })),
    ),
  };
}
