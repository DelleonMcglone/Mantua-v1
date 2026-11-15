/**
 * Task 001 (D-152) — the consensus: one probability per game per snapshot
 * from the books' no-vig home probabilities.
 *
 *   median   — the default (robust to one book's stale or outlying line);
 *   mean     — the plain average;
 *   weighted — a weighted mean, weight 1 unless the book is named in the
 *              weights table (Pinnacle 3 by default, as the sharp book).
 * Quotes outside (0, 1) are ignored and never counted. The result names
 * every contributing book so a reader can see what the number rests on.
 * Pure.
 */

export const AGGREGATE_METHODS = ["median", "mean", "weighted"] as const;
export type AggregateMethod = (typeof AGGREGATE_METHODS)[number];

/** Default per-book weights for the `weighted` method; every other book is 1. */
export const DEFAULT_BOOK_WEIGHTS: Readonly<Record<string, number>> = { pinnacle: 3 };

export interface BookQuote {
  book: string;
  /** No-vig home win probability in (0, 1). */
  homeProb: number;
}

export interface Consensus {
  homeProb: number;
  awayProb: number;
  bookCount: number;
  /** Contributing bookmaker keys, in input order. */
  books: string[];
  method: AggregateMethod;
}

const usable = (q: BookQuote): boolean =>
  Number.isFinite(q.homeProb) && q.homeProb > 0 && q.homeProb < 1;

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Aggregate the books' no-vig home probabilities into one.
 * @param quotes one entry per book; invalid probabilities are skipped
 * @param method `median` | `mean` | `weighted`
 * @param weights per-book weights for `weighted` (default: Pinnacle 3)
 * @returns the consensus, or null when no quote is usable
 */
export function aggregateConsensus(
  quotes: readonly BookQuote[],
  method: AggregateMethod,
  weights: Readonly<Record<string, number>> = DEFAULT_BOOK_WEIGHTS,
): Consensus | null {
  const ok = quotes.filter(usable);
  if (ok.length === 0) return null;
  const probs = ok.map((q) => q.homeProb);
  let homeProb: number;
  if (method === "median") homeProb = median(probs);
  else if (method === "mean") homeProb = probs.reduce((s, p) => s + p, 0) / probs.length;
  else {
    let num = 0;
    let den = 0;
    for (const q of ok) {
      const w = weights[q.book] ?? 1;
      num += w * q.homeProb;
      den += w;
    }
    homeProb = num / den;
  }
  return {
    homeProb,
    awayProb: 1 - homeProb,
    bookCount: ok.length,
    books: ok.map((q) => q.book),
    method,
  };
}
