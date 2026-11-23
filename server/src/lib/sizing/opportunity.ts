/**
 * Task 018 — an opportunity as sizing reads it: Tasks 014–017 evaluated
 * at any size from the live inputs (EV, its interval, the net effective
 * price, the payout probability's percentiles and the void terms), and
 * the venue's order limits. Moved here from `size-read.ts` unchanged.
 */

/** Task 014–016's result at one size, reduced to what sizing reads. */
import type { Field } from "../contract-spec/model.ts";
import { evaluate, type EvInputs, type EvResult } from "../ev/evaluate.ts";
import { liquidityOf, SEARCH_DRAWS } from "../liquidity/ev-liquidity.ts";
import type { Opportunity, Quote } from "./types.ts";

function quoteOf(x: EvResult): Quote | null {
  if (!x.evaluable || !x.price.complete) return null;
  const e = x.netEv ?? x.ev;
  // the net effective price: average fill + fees + other costs (the delay is a forecast, not a charge)
  const charged = (x.costs?.components ?? [])
    .filter((c) => c.name === "fees" || c.name === "other")
    .reduce((a, c) => a + c.perContract, 0);
  const u = x.payout.uncertainty.intervals;
  return {
    label: x.label,
    netEv: e.perContract,
    low: e.interval.low,
    high: e.interval.high,
    price: x.price.averagePrice + charged,
    notRefunded: charged,
    pCentral: x.payout.probability,
    p25: u["50"][0],
    p10: u["80"][0],
    pVoid: x.payout.pVoid,
  };
}

/**
 * @param i Task 014's inputs at as_of, with the cost model
 * @returns the opportunity sizing reads
 */
export function opportunityOf(i: EvInputs): Opportunity {
  const t = i.spec?.spec.trading;
  const known = (f: Field<number> | undefined): number | null =>
    f?.status === "known" ? f.value : null;
  const minOrder = known(t?.minOrderSize) ?? 1;
  const base = evaluate({ ...i, size: minOrder });
  const liq = liquidityOf({ ...i, size: minOrder }, base);
  const outcome = i.spec?.spec.identity.outcome;
  const memo = new Map<number, Quote | null>();
  return {
    contractId: i.contractId,
    side: i.side,
    venue: i.spec?.spec.identity.venue ?? "",
    gameId: i.game.gameId,
    teamKey: outcome?.kind === "winner" ? outcome.teamKey : "unknown",
    asOf: i.asOf,
    minOrder,
    maxOrder: known(t?.maxOrderSize),
    positionLimit: known(t?.positionLimit),
    liquidityLabel: base.evaluable ? base.liquidity.label : "not tradeable",
    conservativeCapacity: liq?.capacity.conservative ?? 0,
    at: (size) => {
      if (!memo.has(size)) memo.set(size, quoteOf(evaluate({ ...i, size, draws: SEARCH_DRAWS })));
      return memo.get(size) ?? null;
    },
    sources: {
      evResult: base.evaluable ? base.sources.probability : null,
      specVersion: i.spec?.version ?? null,
      bookReceivedAt: i.book?.receivedAt ?? null,
      costModel: i.costs?.id ?? null,
      liquidityLabel: base.evaluable ? base.liquidity.label : null,
      conservativeCapacity: liq?.capacity.conservative ?? null,
    },
  };
}
