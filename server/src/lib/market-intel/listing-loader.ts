/**
 * MKT-03 — the comparison's loader for the user stack (Phase A, pull
 * request A4), over a game the market aggregator has already compared
 * (`priceComparison`). That result holds one quoted price per platform and
 * no settlement rules, no book and no expiry, so nothing in it can be
 * matched or ranked: the Polymarket listing is set aside with that reason
 * and its quote is given as a reference price, for the tool's rights check.
 * No best price can come out of it. The quote was read from the venue when
 * the comparison was made, so past the limit for a book (`MAX_STALE_MS`) it
 * is not shown.
 *
 * Left out: Kalshi's row, not read at all (plan, decision 3); Mantua's own
 * row, whose source has no data-source registry id to check; and the cost
 * of a stake, which is for dollars and not for a number of contracts.
 * Nothing is fetched here: the caller supplies the finished comparison.
 */

import type { GameComparison } from "../aggregator/types.ts";
import { MAX_STALE_MS } from "./compare.ts";
import { VENUE_SOURCE } from "./venue-rights.ts";
import type { ComparisonLoader, ComparisonToolInput } from "./tool.ts";

const VENUE = "polymarket";
export const NO_RULES =
  "the listing carries no settlement rules, so the contract cannot be matched";

/**
 * @param compared the aggregator's comparison of the asked game and side, or null when it has none; `gameId` is the provider's event id
 * @returns a loader that gives reference prices only
 */
export function listingComparisonLoader(
  compared: (input: ComparisonToolInput) => Promise<GameComparison | null>,
): ComparisonLoader {
  return async (input, venues) => {
    const game = await compared(input);
    if (game === null) return null;
    if (game.providerEventId !== input.gameId || game.side !== input.outcome)
      throw new Error("listingComparisonLoader: the comparison is for another game or side");
    const row = game.platforms.find((p) => p.platform === VENUE);
    // A finished or postponed game's last quote is not a price of anything still open.
    const quoted = game.phase === "pregame" || game.phase === "live";
    if (!venues.includes(VENUE) || row?.status !== "ok" || !quoted)
      return { contracts: [], references: [] };
    const at = row.priceAsOf === null ? null : Date.parse(row.priceAsOf);
    const bps: unknown = row.priceBps;
    return {
      contracts: [],
      references: [
        {
          kind: "reference",
          source: `${row.priceBasis}, as listed`,
          sourceId: VENUE_SOURCE[VENUE] ?? null,
          price: typeof bps === "number" ? bps / 10_000 : null,
          at,
          maxAgeMs: MAX_STALE_MS,
        },
      ],
      setAside: [{ venue: VENUE, contractId: row.marketId, reasons: [NO_RULES] }],
    };
  };
}
