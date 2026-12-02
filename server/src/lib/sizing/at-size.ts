/**
 * Task 018 — a trade at a size the user chose, in the same terms sizing
 * uses for its own recommendation: Tasks 014–016's quote at that size
 * (net EV per contract with its interval and label, the net effective
 * price, the payout probabilities), and the money at stake. Buying an
 * outcome token, the most it can lose is what it costs; the most it can
 * pay is the contracts times the payout per contract. The trade preview
 * (Task 028) shows these numbers and computes none itself. Pure.
 */

import type { Opportunity, Quote } from "./types.ts";

const r2 = (x: number): number => Math.round(x * 100) / 100 + 0;
const r5 = (x: number): number => Math.round(x * 100_000) / 100_000 + 0;

export interface AtSize {
  contracts: number;
  quote: Quote;
  /** Contracts × the net effective price (average fill + fees + other costs). */
  totalCostUsd: number;
  /** The whole cost: an outcome token can settle at zero. */
  maxLossUsd: number;
  /** Contracts × the payout per contract. */
  maxPayoutUsd: number;
  /** Net EV per contract × contracts, and its interval. */
  netEvUsd: number;
  netEvIntervalUsd: [number, number];
  /** The payout probability at which net EV is zero: the net effective price per dollar of payout. */
  breakEvenProbability: number;
  /** Mantua's central payout probability less the break-even probability. */
  marginOverBreakEven: number;
  /** The chosen size less Task 018's recommended size (negative: smaller). */
  overRecommendation: number;
}

/**
 * @param o the opportunity (Tasks 014–017 at any size)
 * @param contracts the size chosen
 * @param payoutPerContractUsd what one contract pays when it wins (Task 013)
 * @param recommended Task 018's recommended size for the same opportunity
 * @returns the trade at that size, or null when that size cannot be evaluated or does not fill
 */
export function atSize(
  o: Opportunity,
  contracts: number,
  payoutPerContractUsd: number,
  recommended: number,
): AtSize | null {
  if (!(contracts > 0) || !(payoutPerContractUsd > 0)) return null;
  const q = o.at(contracts);
  if (!q) return null;
  const cost = r2(contracts * q.price);
  const breakEven = r5(q.price / payoutPerContractUsd);
  return {
    contracts,
    quote: q,
    totalCostUsd: cost,
    maxLossUsd: cost,
    maxPayoutUsd: r2(contracts * payoutPerContractUsd),
    netEvUsd: r2(q.netEv * contracts),
    netEvIntervalUsd: [r2(q.low * contracts), r2(q.high * contracts)],
    breakEvenProbability: breakEven,
    marginOverBreakEven: r5(q.pCentral - breakEven),
    overRecommendation: r2(contracts - recommended),
  };
}
