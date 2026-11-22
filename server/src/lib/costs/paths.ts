/**
 * Task 016 — the two optional paths of a cost estimate.
 *
 *  - Maker (a resting buy at the best bid): no fee (the schedule), and a
 *    separate, approximate estimate of the cost of not getting filled:
 *    crossing to the ask afterwards costs (ask − bid) plus the taker fee
 *    per contract, weighted by the measured chance of no fill.
 *  - Exit (closing before settlement): the closing sale's spread, impact
 *    and fee, estimated on the book at as_of because the exit book is not
 *    known. Informational: Task 014's EV holds to settlement.
 * Pure; fills come from Task 012's book walk.
 */

import type { TopOfBook } from "../venue-data/model.ts";
import { walkBook } from "../venue-data/executable.ts";
import { fillFee, orderFee } from "./fees.ts";
import type { FeeParams } from "./schedule.ts";
import type { CostComponent, CostInput, Costs } from "./types.ts";

const r5 = (x: number): number => Math.round(x * 100_000) / 100_000 + 0;

/**
 * @param i the cost input
 * @param p the fee parameters in force
 * @param top the top of the book at as_of
 */
export function makerEstimate(i: CostInput, p: FeeParams, top: TopOfBook): Costs["maker"] {
  const bid = top.bestBid ?? 0;
  const ask = top.bestAsk;
  const cross = ask === null ? 0 : r5(ask - bid + fillFee(p, 1, ask, "taker"));
  const prob = i.makerFill?.probability ?? null;
  return {
    restingPrice: bid,
    fillProbability: prob,
    costIfNotFilledPerContract: cross,
    expectedNotFilledCostPerContract: prob === null ? null : r5((1 - prob) * cross),
    note:
      prob === null
        ? "Approximate. Fill probability not measured: too little stored price history."
        : `Approximate: the share of ${String(i.makerFill?.pairs ?? 0)} past windows in which the best ask fell to the resting bid.`,
  };
}

/**
 * @param i the cost input
 * @param p the fee parameters in force
 * @param contracts the position to close
 * @param version the schedule version
 */
export function exitCosts(
  i: CostInput,
  p: FeeParams,
  contracts: number,
  version: number,
): Costs["exit"] {
  const walk = walkBook(i.book, "sell", contracts);
  const mid = walk.mid;
  const best = walk.fills.at(0)?.price ?? null;
  if (walk.averagePrice === null || best === null)
    return { components: [], totalUsd: 0, note: "no bids at as_of: an exit cannot be estimated" };
  const n = walk.filledContracts;
  const c = (name: CostComponent["name"], usd: number, note: string): CostComponent => ({
    name,
    usd: r5(usd),
    perContract: r5(usd / n),
    inFillPrice: name !== "fees",
    note,
  });
  const components = [
    c("spread", mid === null ? 0 : (mid - best) * n, "mid − best bid"),
    c(
      "impact",
      (best - walk.averagePrice) * n,
      "best bid − average sale price (Task 012 book walk)",
    ),
    c(
      "fees",
      orderFee(p, walk.fills, "taker"),
      `taker fee on the sale, schedule version ${String(version)}`,
    ),
  ];
  return {
    components,
    totalUsd: r5(components.reduce((a, x) => a + x.usd, 0)),
    note: `Estimated on the book at as_of: the exit book is not known. ${String(n)} of ${String(contracts)} contracts would sell. Not subtracted from EV, which holds to settlement.`,
  };
}
