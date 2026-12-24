/**
 * Task 017 — slippage validation: Task 016's predicted cost of a simulated
 * order at the decision time against what the same order would have cost
 * on the stored book one fill horizon later, by venue, size, liquidity
 * level and time before kickoff. The comparison itself is Task 016's
 * (`accuracyRows`, `accuracyReport`); this file only splits the stored
 * books by time before kickoff and reads the result.
 *
 * A group whose costs are underestimated on average by more than
 * FIX_THRESHOLD over at least FIX_MIN_ROWS orders is logged as a fix for
 * Task 016. The fix (a documented change fitted on training seasons only)
 * is made there, never here.
 */

import {
  accuracyReport,
  accuracyRows,
  type AccuracyRow,
  type StoredBook,
} from "../costs/accuracy.ts";
import type { Bucket } from "../uncertainty/price.ts";
import { TIME_BUCKETS, timeBucket, type TimeBucket } from "./over-time.ts";

export const FIX_THRESHOLD = 0.005;
export const FIX_MIN_ROWS = 30;

type Delay = (b: Bucket) => { expected: number; sd: number } | null;
type Series = { kickoff: number; books: readonly StoredBook[] };
export type SlippageRows = Map<TimeBucket, AccuracyRow[]>;

/** Add one contract's rows by time before kickoff. The books are not kept. */
export function addSlippageRows(
  rows: SlippageRows,
  venue: string,
  s: Series,
  horizonMs: number,
  delay: Delay,
): void {
  for (const bucket of TIME_BUCKETS) {
    const part = s.books.filter((b) => timeBucket(s.kickoff - b.t) === bucket);
    const list = rows.get(bucket) ?? [];
    for (const r of accuracyRows(venue, [part], horizonMs, delay)) list.push(r);
    rows.set(bucket, list);
  }
}

/**
 * @param venue the venue
 * @param series each contract's stored books (ascending) with its kickoff
 * @param horizonMs decision to fill
 * @param delay Task 016's predicted delay for a liquidity level
 */
export function slippageValidation(
  venue: string,
  series: readonly Series[],
  horizonMs: number,
  delay: Delay,
) {
  const rows: SlippageRows = new Map();
  for (const s of series) addSlippageRows(rows, venue, s, horizonMs, delay);
  return slippageReport(rows);
}

/** The comparison over rows collected with `addSlippageRows`. */
export function slippageReport(rows: SlippageRows) {
  const byTime = TIME_BUCKETS.map((bucket: TimeBucket) => ({
    timeToKickoff: bucket,
    ...accuracyReport(rows.get(bucket) ?? []),
  })).filter((r) => r.n > 0);
  const fixesFor016 = byTime.flatMap((r) =>
    r.groups
      .filter((g) => g.n >= FIX_MIN_ROWS && g.bias > FIX_THRESHOLD)
      .map(
        (g) =>
          `${g.venue}, ${g.liquidity} books, ${String(g.size)} contracts, ${r.timeToKickoff}: costs underestimated by ${String(g.bias)} per contract over ${String(g.n)} orders`,
      ),
  );
  return {
    n: byTime.reduce((a, r) => a + r.n, 0),
    byTime,
    fixesFor016,
    note: byTime.length === 0 ? "no pair of stored books a fill horizon apart yet" : null,
  };
}
