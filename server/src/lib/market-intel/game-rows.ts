/**
 * MKT-04 — one game's comparison as flat rows, for a surface that takes a
 * game and nothing else (the ops assistant's `compare_game`, B1): the home
 * and the away contract on each venue the loader reads, bought at one fixed
 * size. Each row holds the equivalence verdict, the net price after fees,
 * the source, the freshness and the restriction label, or "unavailable"
 * with the reason.
 *
 * The rights check is `runComparison`'s, run before anything is loaded, for
 * the destination the caller names. A net price is given only for a row the
 * engine calls `ok`: a stale, partial, unmatched or fee-less one shows its
 * reasons instead. The size, and every other number, is given only beside a
 * price, so a withheld comparison puts no number in front of a reader or of
 * the assistant's answer check. Reference prices are left out: they are not
 * a venue's row.
 */

import { LOADER_VENUES } from "./loader.ts";
import {
  runComparison,
  type ComparisonLoader,
  type ComparisonToolResult,
  type ToolExecutableRow,
} from "./tool.ts";
import type { VenueRights } from "./venue-rights.ts";

/** Contracts per row: the size the assistant's cost and value tools start from. */
export const GAME_ROW_SIZE = 10;
/** The outcomes compared. A Draw is a three-outcome market's, which no stored contract is. */
const OUTCOMES = ["home", "away"] as const;

export const UNAVAILABLE = "unavailable";
export const GAME_ROWS_NOTE =
  "One row per outcome and venue, for buying its YES contract. The rows are not a ranking and no venue is named as better. A net price is per contract, fees included, for the size in the row. Where a value is unavailable, its reason says why.";

/** Scalars only, most important first: the assistant's plain table shows the first eight. */
export interface GameVenueRow {
  outcome: "home" | "away" | "draw";
  venue: string;
  restriction: VenueRights["label"];
  equivalence: ToolExecutableRow["equivalence"];
  netPrice: number | typeof UNAVAILABLE;
  source: string;
  freshness: "fresh" | "stale" | typeof UNAVAILABLE;
  /** Why something is unavailable, and what must be known about the match; null when there is nothing. */
  reason: string | null;
  contractId: string | null;
  bookReceivedAt: string | null;
  sizeContracts: number | null;
}

/**
 * @param c one outcome's comparison
 * @returns its venue rows, flat
 */
export function venueRowsOf(c: ComparisonToolResult): GameVenueRow[] {
  return c.rows.flatMap((r): GameVenueRow[] => {
    if (r.label !== "executable") return [];
    const rights = c.rights.find((x) => x.venue === r.venue);
    const head = { outcome: c.outcome, venue: r.venue, equivalence: r.equivalence };
    // Default deny: a row whose venue has no usable rights entry shows nothing but why.
    if (rights?.usable !== true || r.status === "restricted")
      return [
        {
          ...head,
          restriction: "restricted",
          equivalence: "no_verdict",
          netPrice: UNAVAILABLE,
          source: UNAVAILABLE,
          freshness: UNAVAILABLE,
          reason: (rights?.reasons ?? r.reasons).join("; "),
          contractId: null,
          bookReceivedAt: null,
          sizeContracts: null,
        },
      ];
    const net = r.status === "ok" ? (r.quote?.netPricePerContract ?? null) : null;
    const reasons = [...r.reasons, ...r.notes, ...rights.reasons];
    return [
      {
        ...head,
        restriction: rights.label,
        netPrice: net ?? UNAVAILABLE,
        source: rights.source ?? UNAVAILABLE,
        // A quote is only ever computed from a book that was not stale.
        freshness: r.quote !== null ? "fresh" : r.status === "stale" ? "stale" : UNAVAILABLE,
        reason: reasons.length > 0 ? reasons.join("; ") : null,
        contractId: r.contractId,
        bookReceivedAt: r.receivedAt,
        sizeContracts: net === null ? null : c.sizeContracts,
      },
    ];
  });
}

/**
 * @param gameId the game, as the schedule lists it
 * @param inferenceDestination the model provider the rows are sent to, or null for none
 * @param load the loader; not called unless a venue may be used for the destination
 * @param now unix ms
 * @returns the rows of both outcomes; it does not throw, a failure is a row's reason
 */
export async function gameVenueRows(
  gameId: string,
  inferenceDestination: string | null,
  load: ComparisonLoader,
  now: number,
): Promise<{ venues: GameVenueRow[]; venuesNote: string }> {
  const venues: GameVenueRow[] = [];
  // One after the other: each read can hold a venue's whole week (Task 032 correction).
  for (const outcome of OUTCOMES)
    venues.push(
      ...venueRowsOf(
        await runComparison(
          { gameId, outcome, side: "buy", sizeContracts: GAME_ROW_SIZE },
          { venues: LOADER_VENUES, inferenceDestination, load },
          now,
        ),
      ),
    );
  return { venues, venuesNote: GAME_ROWS_NOTE };
}
