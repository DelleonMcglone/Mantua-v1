/**
 * Task 016 — `estimateCosts`: every cost of entering a position, from the
 * book at as_of, the fee schedule in force at as_of and Task 015's measured
 * price movement. Pure. Prices and fills come from Task 012's book walk;
 * this file never walks a book itself.
 *
 *  - spread = best price − mid; impact = average fill − best price: both
 *    inside the fill price.
 *  - fees: the schedule's formula on the order's fills.
 *  - delay: the measured mean adverse move of the best ask over the fill
 *    horizon (a favourable drift is not credited), with its 80% range.
 *  - other: the schedule's per-trade costs. Per-account costs are listed
 *    apart and never spread over trades.
 */

import { MIN_PRICE_PAIRS } from "../uncertainty/constants.ts";
import { topOfBook } from "../venue-data/book.ts";
import { walkBook } from "../venue-data/executable.ts";
import { feeParamsProblem, orderFee } from "./fees.ts";
import { exitCosts, makerEstimate } from "./paths.ts";
import { paramsFor, scheduleAt } from "./schedule.ts";
import type { CostComponent, CostInput, CostResult } from "./types.ts";

export const r5 = (x: number): number => Math.round(x * 100_000) / 100_000 + 0;
const Z80 = 1.2816;

/** @param i the order, the book, the schedules and the measured price movement */
export function estimateCosts(i: CostInput): CostResult {
  const v = scheduleAt(i.versions, i.asOf);
  if (!v) return { available: false, reason: "no fee schedule in force at as_of" };
  const fp = paramsFor(v, i.feeType);
  if (!fp.ok) return { available: false, reason: fp.reason };
  const problem = feeParamsProblem(fp.params);
  if (problem !== null) return { available: false, reason: problem };
  if (i.priceRisk && ![i.priceRisk.mean, i.priceRisk.sd, i.priceRisk.pairs].every(Number.isFinite))
    return { available: false, reason: "the measured price movement is not a number" };
  const top = topOfBook(i.book);
  const maker = i.orderType === "maker";
  if (maker && top.bestBid === null) return { available: false, reason: "no bid to rest beside" };
  const walk = walkBook(i.book, "buy", i.size);
  if (!maker && (walk.averagePrice === null || top.bestAsk === null))
    return { available: false, reason: "nothing to buy at as_of" };
  const filled = maker ? i.size : walk.filledContracts;
  const best = maker ? (top.bestBid ?? 0) : (top.bestAsk ?? 0);
  const avg = maker ? best : (walk.averagePrice ?? best);
  const fills = maker
    ? [{ price: best, native: String(best), contracts: filled, usd: best * filled }]
    : walk.fills;
  const comp = (
    name: CostComponent["name"],
    usd: number,
    inFillPrice: boolean,
    note: string,
    rangeUsd?: [number, number],
  ): CostComponent => ({
    name,
    usd: r5(usd),
    perContract: r5(usd / filled),
    inFillPrice,
    note,
    ...(rangeUsd ? { rangeUsd } : {}),
  });
  const measured = !maker && i.priceRisk !== null && i.priceRisk.pairs >= MIN_PRICE_PAIRS;
  const drift = measured ? Math.max(i.priceRisk?.mean ?? 0, 0) : 0;
  const sd = measured ? (i.priceRisk?.sd ?? 0) : 0;
  const other = v.other.filter((o) => o.scope === "per_trade");
  const components = [
    comp(
      "spread",
      top.mid === null ? 0 : (best - top.mid) * filled,
      true,
      top.mid === null ? "one-sided book: no mid, spread not measured" : "best price − mid",
    ),
    comp("impact", (avg - best) * filled, true, "average fill − best price (Task 012 book walk)"),
    comp(
      "fees",
      orderFee(fp.params, fills, i.orderType),
      false,
      `${i.orderType} fee, schedule version ${String(v.version)}`,
    ),
    comp(
      "delay",
      drift * filled,
      false,
      maker
        ? "a resting order does not chase the price: see the not-filled estimate"
        : measured
          ? `mean adverse move of the best ask over the fill horizon, ${i.priceRisk?.bucket ?? ""} books (${String(i.priceRisk?.pairs ?? 0)} steps); a favourable drift is not credited`
          : "not measured: too little stored price history",
      [r5((drift - Z80 * sd) * filled), r5((drift + Z80 * sd) * filled)],
    ),
    comp(
      "other",
      other.reduce((a, o) => a + (o.usd ?? 0), 0),
      false,
      other.map((o) => `${o.name}: ${o.note}`).join(" ") || "none listed",
    ),
  ];
  const sum = (f: (c: CostComponent) => boolean) =>
    r5(components.filter(f).reduce((a, c) => a + c.usd, 0));
  const totalUsd = sum(() => true);
  const subtractUsd = sum((c) => !c.inFillPrice);
  return {
    available: true,
    venue: i.venue,
    contractId: i.contractId,
    side: "buy",
    orderType: i.orderType,
    path: i.path,
    sizeContracts: i.size,
    filledContracts: filled,
    unfilledContracts: maker ? 0 : walk.unfilledContracts,
    mid: top.mid,
    bestPrice: best,
    averagePrice: avg,
    components,
    totalUsd,
    totalPerContract: r5(totalUsd / filled),
    subtractUsd,
    subtractPerContract: r5(subtractUsd / filled),
    perAccount: v.other
      .filter((o) => o.scope === "per_account")
      .map((o) => ({ name: o.name, usd: o.usd, note: o.note, source: o.source })),
    schedule: {
      venue: i.venue,
      version: v.version,
      validFrom: v.validFrom,
      feeType: i.feeType ?? "",
      review: v.review,
    },
    maker: maker ? makerEstimate(i, fp.params, top) : null,
    exit: i.path === "close_before_settlement" ? exitCosts(i, fp.params, filled, v.version) : null,
    includes: components.map((c) => (c.inFillPrice ? `${c.name} (inside the fill price)` : c.name)),
    excludes: [
      "per-account costs (deposit, withdrawal, conversion): shown, not allocated to trades",
      ...(measured || maker ? [] : ["delay cost (not measured)"]),
    ],
    assumptions: v.assumptions,
    sources: v.sources.map((s) => s.url),
  };
}
