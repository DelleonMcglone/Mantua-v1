/**
 * Task 016 — net EV for Task 014's output, from the costs object.
 *
 *   net EV per contract = EV at the fill − (fees + delay + other) per contract
 *
 * The EV at the fill already pays the average fill price, which contains
 * spread and impact, so those are not subtracted again. The interval is
 * Task 015's joint simulation with the same fixed costs subtracted in every
 * draw (the price source carries the delay's spread). The hurdle is the
 * edge over the mid needed for net EV > 0:
 *   (average fill − mid) + (fees + delay + other) ÷ (1 − P(void)).
 * Pure.
 */

import type { Costs } from "../costs/types.ts";
import type { Uncertainty } from "../uncertainty/types.ts";
import { AFTER_COSTS } from "./costs.ts";
import type { EvAtFill } from "./formula.ts";
import type { EvInterval } from "./label.ts";

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const pts = (x: number): string => (x * 100).toFixed(1);

/**
 * @param c the costs object
 * @param ev EV at the fill, before costs
 * @param net the net EV's uncertainty (Task 015, costs subtracted per draw)
 * @param payout the payout probability with its 95% interval and void probability
 */
export function netEv(
  c: Costs,
  ev: EvAtFill,
  net: Uncertainty,
  payout: { probability: number; low: number; high: number; pVoid: number },
) {
  const perContract = r4(ev.perContract - c.subtractPerContract);
  const overFill = c.subtractPerContract / (1 - payout.pVoid);
  const breakEven = r4(c.averagePrice + overFill);
  const interval: EvInterval = {
    low: net.intervals["95"][0],
    central: net.central,
    high: net.intervals["95"][1],
    breakEven,
    lowMinusBreakEven: r4(payout.low - breakEven),
    uncertainty: net,
  };
  const ref = c.mid ?? c.bestPrice;
  const needed = r4(c.averagePrice - ref + overFill);
  const edge = (p: number) => r4(p - ref);
  return {
    basis: AFTER_COSTS,
    perContract,
    total: r4(perContract * c.filledContracts),
    perDollar: c.averagePrice > 0 ? r4(perContract / c.averagePrice) : 0,
    interval,
    hurdle: {
      reference: c.mid === null ? ("best price (no mid)" as const) : ("mid" as const),
      neededEdge: needed,
      overFillPrice: r4(overFill),
      estimatedEdge: edge(payout.probability),
      estimatedEdgeInterval: [edge(payout.low), edge(payout.high)] as [number, number],
      note: `This contract needs a ${pts(needed)}-point edge over the ${c.mid === null ? "best price" : "mid"} at ${String(c.sizeContracts)} contracts; the estimate is ${pts(edge(payout.probability))} (95% interval ${pts(edge(payout.low))} to ${pts(edge(payout.high))}).`,
    },
  };
}
