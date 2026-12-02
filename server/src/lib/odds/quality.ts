/**
 * Task 001 (D-152) — data-quality flags, raised rather than filtered.
 *
 * Two levels. `snapshotFlags` looks at one game's quotes in one snapshot:
 * a single book, a probability outside (0, 1), an overround outside the
 * plausible band, a book whose own last update is far older than the
 * snapshot, and a large spread between the highest and lowest book.
 * `gameFlags` looks at a game's consensus rows against its kickoff: no
 * pre-kickoff row at all, or a closing row so far before kickoff that it
 * is not a closing line in any useful sense. Thresholds are exported so
 * the report can print them. Pure.
 */

export const QUALITY_THRESHOLDS = {
  /** Two-way overround below this is a mistake or an arbitrage, not a book. */
  minOverround: 0.0,
  /** Above this the book is pricing something other than a two-way moneyline. */
  maxOverround: 0.15,
  /** A book quote older than this at snapshot time is stale. */
  staleQuoteMs: 48 * 3_600_000,
  /** Max − min no-vig home probability across books. */
  maxBookGap: 0.1,
  /** A "closing" row older than this before kickoff is flagged. */
  closingStaleMs: 24 * 3_600_000,
} as const;

export type SnapshotFlag =
  | "single_book"
  | "probability_out_of_range"
  | "overround_implausible"
  | "stale_quote"
  | "book_gap_large";
export type GameFlag = "missing_closing_line" | "closing_line_stale";

export interface QualityQuote {
  book: string;
  homeImplied: number;
  awayImplied: number;
  homeProb: number;
  lastUpdateMs: number | null;
}

/**
 * Flags for one game's quotes in one snapshot.
 * @param quotes the books quoting the game at this snapshot
 * @param snapshotMs the snapshot time, unix ms
 */
export function snapshotFlags(quotes: readonly QualityQuote[], snapshotMs: number): SnapshotFlag[] {
  const t = QUALITY_THRESHOLDS;
  const flags: SnapshotFlag[] = [];
  if (quotes.length === 1) flags.push("single_book");
  if (quotes.some((q) => !(q.homeProb > 0 && q.homeProb < 1)))
    flags.push("probability_out_of_range");
  if (
    quotes.some((q) => {
      const o = q.homeImplied + q.awayImplied - 1;
      return o < t.minOverround || o > t.maxOverround;
    })
  )
    flags.push("overround_implausible");
  if (quotes.some((q) => q.lastUpdateMs !== null && snapshotMs - q.lastUpdateMs > t.staleQuoteMs))
    flags.push("stale_quote");
  const probs = quotes.map((q) => q.homeProb).filter((p) => p > 0 && p < 1);
  if (probs.length > 1 && Math.max(...probs) - Math.min(...probs) > t.maxBookGap)
    flags.push("book_gap_large");
  return flags;
}

/**
 * Flags for one game's consensus rows against its kickoff.
 * @param rows every consensus row for the game (any order)
 * @param kickoffMs the canonical kickoff, unix ms
 */
export function gameFlags(
  rows: readonly { asOfMs: number; kickoffMs: number }[],
  kickoffMs: number,
): GameFlag[] {
  const pre = rows.filter((r) => r.asOfMs < kickoffMs).map((r) => r.asOfMs);
  if (pre.length === 0) return ["missing_closing_line"];
  const closing = Math.max(...pre);
  return kickoffMs - closing > QUALITY_THRESHOLDS.closingStaleMs ? ["closing_line_stale"] : [];
}
