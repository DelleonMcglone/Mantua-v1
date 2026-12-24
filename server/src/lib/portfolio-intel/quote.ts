/**
 * What a size costs in cash, from the costs module's estimate at that
 * size: the fill plus every cost on top of it. One definition for the
 * optimizer and for a proposed addition. Pure.
 */

import type { CostResult } from "../costs/types.ts";

export interface Quote {
  /** Cash per contract. */
  price: number;
  /** The cash that leaves, rounded up to the cent. */
  stakeUsd: number;
  feesUsd: number;
  otherCostsUsd: number;
}

const upCent = (x: number): number => Math.ceil(x * 100 - 1e-7) / 100 + 0;

/**
 * @param costs the costs module's estimate at a size
 * @param n contracts
 * @returns the quote, or null when the size cannot be priced or filled in full
 */
export function quoteAt(costs: (contracts: number) => CostResult, n: number): Quote | null {
  let k: CostResult;
  try {
    k = costs(n);
  } catch {
    // a costs estimate that throws is a size that cannot be priced
    return null;
  }
  if (!k.available || k.unfilledContracts > 0 || k.filledContracts !== n) return null;
  const amounts = [k.averagePrice, k.subtractPerContract, k.subtractUsd];
  if (amounts.some((x) => !(Number.isFinite(x) && x >= 0))) return null;
  // the cash that leaves: the fill plus everything on top, never less than the per-contract figure says
  const cash = Math.max(
    n * (k.averagePrice + k.subtractPerContract),
    n * k.averagePrice + k.subtractUsd,
  );
  const price = cash / n;
  if (!(price > 0 && price < 1)) return null;
  const fees = k.components
    .filter((x) => x.name === "fees" && !x.inFillPrice)
    .reduce((a, x) => a + x.usd, 0);
  if (!(Number.isFinite(fees) && fees >= 0)) return null;
  return {
    price,
    stakeUsd: upCent(cash),
    feesUsd: fees,
    otherCostsUsd: Math.max(k.subtractUsd - fees, 0),
  };
}
