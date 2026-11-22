/**
 * Task 016 — cost accuracy on stored books. For each stored book (the
 * decision time t), each size and the first stored book at least one fill
 * horizon later:
 *
 *   predicted cost over mid(t) = (average fill at t − mid(t)) + expected delay
 *   actual cost over mid(t)    =  average fill at the later book − mid(t)
 *   error                      =  actual − predicted
 *
 * split into the delay part (the move of the best ask) and the impact part
 * (the change in the walk beyond the best ask). Reported by venue,
 * liquidity level at t and size: the count, the mean error (bias) and the
 * mean absolute error, and how often the actual delay fell inside the
 * predicted 80% range. Every price is Task 012's book walk. Pure.
 */

import { bucketOf, type Bucket } from "../uncertainty/price.ts";
import { topOfBook } from "../venue-data/book.ts";
import { walkBook } from "../venue-data/executable.ts";
import type { OrderBook } from "../venue-data/model.ts";

export const ACCURACY_SIZES = [10, 100, 1000] as const;
export interface StoredBook {
  t: number;
  book: OrderBook;
}
export interface AccuracyRow {
  venue: string;
  bucket: Bucket;
  size: number;
  error: number;
  delayError: number;
  impactError: number;
  insideDelayRange: boolean;
}
type Delay = (b: Bucket) => { expected: number; sd: number } | null;
const Z80 = 1.2816;
const r5 = (x: number): number => Math.round(x * 100_000) / 100_000 + 0;

/**
 * @param venue the venue
 * @param series each contract's stored books, ascending
 * @param horizonMs decision to fill
 * @param delay the predicted delay per contract for a liquidity level (null: not measured, predicted 0)
 * @param sizes order sizes
 * @returns one row per decision book and size that fills completely at both times
 */
export function accuracyRows(
  venue: string,
  series: readonly (readonly StoredBook[])[],
  horizonMs: number,
  delay: Delay,
  sizes: readonly number[] = ACCURACY_SIZES,
): AccuracyRow[] {
  const out: AccuracyRow[] = [];
  for (const books of series) {
    let j = 0;
    for (const a of books) {
      while (j < books.length && (books[j]?.t ?? Infinity) < a.t + horizonMs) j += 1;
      const b = books.at(j);
      const top = topOfBook(a.book);
      const later = b ? topOfBook(b.book) : null;
      if (
        !b ||
        !later ||
        top.bestAsk === null ||
        later.bestAsk === null ||
        b.t > a.t + 2 * horizonMs
      )
        continue;
      const bucket = bucketOf(top.spread);
      const d = delay(bucket);
      for (const size of sizes) {
        const [w0, w1] = [walkBook(a.book, "buy", size), walkBook(b.book, "buy", size)];
        if (!w0.complete || !w1.complete || w0.averagePrice === null || w1.averagePrice === null)
          continue;
        const move = later.bestAsk - top.bestAsk;
        const expected = d?.expected ?? 0;
        out.push({
          venue,
          bucket,
          size,
          error: r5(w1.averagePrice - w0.averagePrice - expected),
          delayError: r5(move - expected),
          impactError: r5(w1.averagePrice - later.bestAsk - (w0.averagePrice - top.bestAsk)),
          insideDelayRange: d !== null && Math.abs(move - expected) <= Z80 * d.sd + 1e-9,
        });
      }
    }
  }
  return out;
}

/** @param rows accuracy rows @returns the report grouped by venue, liquidity level and size */
export function accuracyReport(rows: readonly AccuracyRow[]) {
  const key = (r: AccuracyRow) => `${r.venue}|${r.bucket}|${String(r.size)}`;
  const groups = [...new Set(rows.map(key))].sort();
  const mean = (xs: number[]) => r5(xs.reduce((a, x) => a + x, 0) / xs.length);
  return {
    n: rows.length,
    note: rows.length === 0 ? "no pair of stored books a fill horizon apart yet" : null,
    groups: groups.map((g) => {
      const rs = rows.filter((r) => key(r) === g);
      const first = rs.at(0);
      return {
        venue: first?.venue ?? "",
        liquidity: first?.bucket ?? "wide",
        size: first?.size ?? 0,
        n: rs.length,
        bias: mean(rs.map((r) => r.error)),
        meanAbsError: mean(rs.map((r) => Math.abs(r.error))),
        delayBias: mean(rs.map((r) => r.delayError)),
        impactBias: mean(rs.map((r) => r.impactError)),
        insideDelayRange: r5(rs.filter((r) => r.insideDelayRange).length / rs.length),
      };
    }),
  };
}
