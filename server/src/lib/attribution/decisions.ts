/**
 * Task 025 — decision-level attribution.
 *
 *   selection   the trades taken against every Actionable call, and every
 *               call with positive predicted EV, in the same period: the
 *               mean realized result per contract of each, from Task
 *               020's own scored calls (at each call's own price)
 *   sizing      each trade's realized result per contract times the
 *               difference between the size traded and a flat stake (Task
 *               018's FLAT_STAKE_PCT of capital), and the size Task 018
 *               recommended. Positive: the size taken did better.
 *   call type   Actionable trades, trades taken against a Pass, Wait or
 *               Investigate call, and the Actionable calls not taken
 *
 * Money is exact (Task 023's micro-units); the comparisons are means per
 * contract. Pure.
 */

import { FLAT_STAKE_PCT } from "../sizing/backtest.ts";
import type { ScoredCall } from "../trade-quality/track.ts";
import { micro, mul, num, quo, sum, ZERO, type Micro } from "../pnl/dec.ts";
import type { Trade } from "./types.ts";

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const mean = (xs: readonly number[]): number | null =>
  xs.length ? r4(xs.reduce((a, x) => a + x, 0) / xs.length) : null;
/** Realized P&L per contract of a trade, from Task 023. */
export const perContract = (t: Trade): Micro =>
  t.quantity === ZERO ? ZERO : quo(t.parts.total, t.quantity);

/** @param trades the trades taken @param calls Task 020's scored calls of the same period */
export function selection(trades: readonly Trade[], calls: readonly ScoredCall[]) {
  const taken = mean(trades.filter((t) => t.entry).map((t) => num(perContract(t))));
  const realized = (cs: readonly ScoredCall[]) =>
    cs.flatMap((c) => (c.realized === null ? [] : [c.realized]));
  const actionable = realized(calls.filter((c) => c.call === "Actionable"));
  const positive = realized(calls.filter((c) => (c.predicted ?? 0) > 0));
  const vs = (m: number | null) => (taken === null || m === null ? null : r4(taken - m));
  return {
    taken: { n: trades.filter((t) => t.entry).length, meanPerContract: taken },
    allActionable: { n: actionable.length, meanPerContract: mean(actionable) },
    allPositiveEv: { n: positive.length, meanPerContract: mean(positive) },
    /** Positive: picking these trades did better than taking every one of them. */
    vsActionable: vs(mean(actionable)),
    vsPositiveEv: vs(mean(positive)),
  };
}

/**
 * @param trades the trades
 * @param capitalUsd the capital a flat stake is a share of
 * @returns the P&L difference from sizing against a flat stake and against Task 018's recommendation
 */
export function sizing(trades: readonly Trade[], capitalUsd: number) {
  const flatUsd = micro(FLAT_STAKE_PCT * capitalUsd);
  const rows = trades
    .filter((t) => t.entry?.averagePrice)
    .map((t) => {
      const pc = perContract(t);
      const flatQty = micro(Math.floor(num(quo(flatUsd, micro(t.entry?.averagePrice ?? 1)))));
      const rec = micro(t.entry?.recommendedContracts ?? 0);
      return {
        id: t.id,
        traded: num(t.quantity),
        flat: num(flatQty),
        recommended: num(rec),
        vsFlat: mul(t.quantity - flatQty, pc),
        vsRecommended: mul(t.quantity - rec, pc),
        /** The size taken differs from Task 018's. */
        differentFromRecommended: t.quantity !== rec,
      };
    });
  return {
    flatStakeUsd: num(flatUsd),
    vsFlat: num(sum(rows.map((r) => r.vsFlat))),
    vsRecommended: num(sum(rows.map((r) => r.vsRecommended))),
    tradesNotAtRecommended: rows.filter((r) => r.differentFromRecommended).length,
    rows: rows.map((r) => ({ ...r, vsFlat: num(r.vsFlat), vsRecommended: num(r.vsRecommended) })),
  };
}

/** @param trades the trades taken @param calls Task 020's scored calls @param tradedCalls the call ids a trade was opened on */
export function byCallType(trades: readonly Trade[], calls: readonly ScoredCall[]) {
  const traded = new Set(trades.flatMap((t) => (t.entry ? [t.entry.callId] : [])));
  const group = (ts: readonly Trade[]) => ({
    n: ts.length,
    realized: num(sum(ts.map((t) => t.parts.total))),
    meanPerContract: mean(ts.map((t) => num(perContract(t)))),
  });
  const missed = calls.filter(
    (c) => c.call === "Actionable" && c.callId !== undefined && !traded.has(c.callId),
  );
  const would = missed.flatMap((c) =>
    c.realized === null || c.contracts === undefined ? [] : [c.realized * c.contracts],
  );
  return {
    actionable: group(trades.filter((t) => t.entry?.call === "Actionable")),
    againstTheCall: group(trades.filter((t) => t.entry && t.entry.call !== "Actionable")),
    unattributed: group(trades.filter((t) => !t.entry)),
    missedActionable: {
      n: missed.length,
      /** What they would have made at the recommended size, at each call's own price. */
      wouldHaveMade: r4(would.reduce((a, x) => a + x, 0)),
      meanPerContract: mean(missed.flatMap((c) => (c.realized === null ? [] : [c.realized]))),
    },
  };
}
