/**
 * Task 016 — which venue is cheapest for equivalent contracts (Task 013
 * equivalence classes) at one size. Equivalent contracts pay the same, so
 * the comparison is the all-in price per contract: the average fill plus
 * fees, delay and other costs. Venues that cannot be priced are listed
 * with the reason, and a single priced venue is said to be no comparison.
 * Pure. (`compareVenues` is the market-intel comparison of books.)
 */

import type { CostResult } from "./types.ts";

const r5 = (x: number): number => Math.round(x * 100_000) / 100_000 + 0;

/**
 * @param entries one costs result per contract of one equivalence class, same size
 * @returns the venues ranked by all-in price, the cheapest, and the unpriced ones
 */
export function compareVenueCosts(
  entries: readonly { venue: string; contractId: string; costs: CostResult }[],
) {
  const ranked = entries
    .flatMap((e) =>
      e.costs.available && e.costs.unfilledContracts === 0
        ? [
            {
              venue: e.venue,
              contractId: e.contractId,
              allInPerContract: r5(e.costs.averagePrice + e.costs.subtractPerContract),
              totalCostPerContract: e.costs.totalPerContract,
              feesPerContract: e.costs.components.find((c) => c.name === "fees")?.perContract ?? 0,
            },
          ]
        : [],
    )
    .sort((a, b) => a.allInPerContract - b.allInPerContract);
  const unpriced = entries.flatMap((e) =>
    !e.costs.available
      ? [{ venue: e.venue, contractId: e.contractId, reason: e.costs.reason }]
      : e.costs.unfilledContracts > 0
        ? [
            {
              venue: e.venue,
              contractId: e.contractId,
              reason: `only ${String(e.costs.filledContracts)} of ${String(e.costs.sizeContracts)} contracts fill`,
            },
          ]
        : [],
  );
  const venues = new Set(ranked.map((r) => r.venue));
  return {
    ranked,
    cheapest: venues.size > 1 ? (ranked.at(0) ?? null) : null,
    unpriced,
    note:
      venues.size > 1
        ? `${ranked.at(0)?.venue ?? ""} is cheapest at this size`
        : venues.size === 1
          ? "one venue priced: nothing to compare (D-164 approves Polymarket only)"
          : "no venue could be priced",
  };
}
