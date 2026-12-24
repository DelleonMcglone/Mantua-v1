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
 * reasons instead, in words without figures: the assistant's answer check
 * accepts any number a result holds, so a figure in a reason ("only 4 of 10
 * contracts fill") could pass an invented price. Beside no price, a row's
 * only digits are the contract's id and the time of its book. Reference
 * prices are left out: they are not a venue's row.
 */

import { USD_USDC_NOTE } from "./equivalence.ts";
import { LOADER_VENUES } from "./loader.ts";
import {
  LABELS,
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
  "One row per outcome and venue, for buying its YES contract. The rows are not a ranking and no venue is named as better. A net price is per contract, fees included, for the size in the row. Where a value is unavailable, its reason says why. Equivalence is against one contract per outcome, the anchor: 'anchor' is that contract itself, 'equivalent' pays on the same terms, 'not_equivalent' pays on different terms, 'ambiguous' means the terms are not fully known, and 'no_verdict' means the contract was not compared, so nothing is known about whether it is the same.";

/** `compare.ts`'s reasons for a stale book. */
const STALE =
  /^(?:book last confirmed|book timestamped by the venue after|book received after|feed: )/;
/** The engine's reasons that hold figures, in words. */
const IN_WORDS: readonly [RegExp, string][] = [
  [/^book last confirmed/, "the book was not confirmed recently enough"],
  [/^feed: /, "the feed did not confirm the book"],
  [/^only .* contracts fill/, "the book fills only part of the size"],
  [/^book not usable/, "the book has levels that cannot be used"],
  [/^fee schedule version/, "the fee schedule in force has not been reviewed"],
  [/^no fee rules for fee type/, "no fee rules for the contract's fee type"],
  [/^fee parameters outside/, "the fee parameters are outside the documented formula"],
];

/** A reason without figures: as it is, in words, or what the row's status means. */
function withoutFigures(reason: string, status: ToolExecutableRow["status"]): string {
  if (!/\d/.test(reason)) return reason;
  if (reason === USD_USDC_NOTE) return "USD and USDC are treated as equal";
  const words = IN_WORDS.find(([re]) => re.test(reason))?.[1];
  return words ?? (status === "ok" ? UNAVAILABLE : LABELS[status]);
}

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
    if (rights?.usable !== true)
      return [
        {
          ...head,
          restriction: "restricted",
          equivalence: "no_verdict",
          netPrice: UNAVAILABLE,
          source: UNAVAILABLE,
          freshness: UNAVAILABLE,
          reason: (rights?.reasons ?? r.reasons)
            .map((x) => withoutFigures(x, "restricted"))
            .join("; "),
          contractId: null,
          bookReceivedAt: null,
          sizeContracts: null,
        },
      ];
    const net = r.status === "ok" ? (r.quote?.netPricePerContract ?? null) : null;
    const given = [...r.reasons, ...r.notes, ...rights.reasons];
    const reasons =
      net === null ? [...new Set(given.map((x) => withoutFigures(x, r.status)))] : given;
    // Read from the reasons, not the status: a more serious status can hide a stale book.
    const stale = r.receivedAt !== null && r.reasons.some((x) => STALE.test(x));
    return [
      {
        ...head,
        restriction: rights.label,
        netPrice: net ?? UNAVAILABLE,
        source: rights.source ?? UNAVAILABLE,
        // A quote is only ever computed from a book that was not stale.
        freshness: r.quote !== null ? "fresh" : stale ? "stale" : UNAVAILABLE,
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
