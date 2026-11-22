/**
 * Task 017 — the liquidity summary beside an EV result: the label, the
 * usable depth, the capacity (EV central and conservative, and impact)
 * and the capacity curve. Net EV at each size is Task 014's `evaluate`
 * with Task 016's costs and Task 015's interval; the impact is the costs
 * object's impact component. Nothing is priced here.
 */

import { evaluate, type EvInputs, type EvResult } from "../ev/evaluate.ts";
import { capacity, capacityCurve, usableDepth, type EvPoint } from "./capacity.ts";

/** Draws per evaluation in the capacity search (the EV result itself keeps Task 015's default). */
export const SEARCH_DRAWS = 1000;

/**
 * @param i the inputs the EV result was computed from
 * @param r the EV result at the requested size
 * @returns the summary, or null when the contract is not evaluable (no EV, no capacity)
 */
export function liquidityOf(i: EvInputs, r: EvResult) {
  if (!r.evaluable || !i.book) return null;
  const displayed = i.book.asks.reduce((a, [, size]) => a + Number(size), 0);
  const usable = usableDepth(displayed, i.reliability?.fragileShare ?? null);
  const min = i.spec?.spec.trading.minOrderSize;
  const minOrder = min?.status === "known" ? min.value : 1;
  const memo = new Map<number, EvResult>();
  const at = (size: number): EvResult => {
    const hit = memo.get(size);
    if (hit) return hit;
    const x = evaluate({ ...i, size, draws: SEARCH_DRAWS });
    memo.set(size, x);
    return x;
  };
  const evAt = (size: number): EvPoint | null => {
    const x = at(size);
    if (!x.evaluable || !x.price.complete) return null;
    const e = x.netEv ?? x.ev;
    return { size, net: e.perContract, low: e.interval.low, high: e.interval.high };
  };
  const impactAt = (size: number): number | null => {
    const x = at(size);
    if (!x.evaluable || !x.price.complete || !x.costs) return null;
    return x.costs.components.find((c) => c.name === "impact")?.perContract ?? null;
  };
  const c = capacity(evAt, impactAt, minOrder, usable);
  return {
    ...r.liquidity,
    displayedDepth: displayed,
    usableDepth: usable,
    depthDiscount:
      i.reliability?.fragileShare === null || i.reliability === undefined
        ? "unmeasured depth counted at half"
        : `fragile share ${String(i.reliability.fragileShare)} removed`,
    basis: r.netEv ? r.netEv.basis : "before fees and execution costs",
    capacity: {
      central: c.ev.central,
      conservative: c.ev.conservative,
      impact: i.costs ? c.impact.size : null,
      impactLimit: c.impact.limit,
      netEvAtConservative: c.netEvAtConservative,
    },
    curve: capacityCurve(evAt, minOrder, usable),
  };
}
