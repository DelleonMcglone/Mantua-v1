/**
 * Task 014 — the secondary parts of an EV: capital lockup to the
 * contract's settlement deadline (Task 013 spec), EV per dollar per day,
 * and, when a cost model is given, net EV. Pure.
 */

import { walkBook } from "../venue-data/executable.ts";
import type { OrderBook } from "../venue-data/model.ts";
import type { EvInputs } from "./evaluate.ts";
import type { EvAtFill } from "./formula.ts";

const DAY = 86_400_000;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;

/**
 * @param i the inputs
 * @param book the book of the contract bought
 * @param ev EV at the requested size
 */
export function lockupAndCosts(i: EvInputs, book: OrderBook, ev: EvAtFill) {
  const late = i.spec?.spec.settlement.lateAfterHours;
  const deadline = late?.status === "known" ? i.game.kickoffMs + late.value * 3_600_000 : null;
  const days = deadline === null ? null : r4((deadline - i.asOf) / DAY);
  const lockup = {
    daysToSettlementDeadline: days,
    evPerDollarPerDay: days !== null && days > 0 ? r4(ev.perDollar / days) : null,
  };
  if (!i.costs) return { lockup, costs: null, netEv: null };
  const fills = walkBook(book, "buy", i.size).fills;
  const c = i.costs.estimate({
    venue: i.spec?.spec.identity.venue ?? "",
    contractId: i.contractId,
    side: "buy",
    fills,
    asOf: i.asOf,
  });
  return {
    lockup,
    costs: { model: i.costs.id, ...c },
    netEv: { total: r4(ev.total - c.totalUsd) },
  };
}
