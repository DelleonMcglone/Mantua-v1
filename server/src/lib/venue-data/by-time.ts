/**
 * Binary searches over series sorted ascending by `t` (stored top-of-book
 * changes, trades). They replace `filter(...)` scans inside per-row loops,
 * which made the 7-day venue-wide measures quadratic: a week of the whole
 * venue blocked the event loop for minutes, and the reads running beside
 * it hit their query timeout (Task 029 gate re-run, 2026-11-24). Each
 * returns exactly what the scan it replaces returned, ties included,
 * provided the series is ascending. Pure.
 */

/**
 * @param xs ascending by t
 * @param t the time
 * @returns the index of the first element with x.t ≥ t (xs.length when none)
 */
export function firstAtOrAfter(xs: readonly { t: number }[], t: number): number {
  let [lo, hi] = [0, xs.length];
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((xs[mid]?.t ?? Infinity) < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * @param xs ascending by t
 * @param t the time
 * @returns the index of the first element with x.t > t (xs.length when none)
 */
export function firstAfter(xs: readonly { t: number }[], t: number): number {
  let [lo, hi] = [0, xs.length];
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((xs[mid]?.t ?? Infinity) <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The last element at or before t: `xs.filter((x) => x.t <= t).at(-1)`.
 * @param xs ascending by t
 * @param t the time
 */
export function lastAtOrBefore<T extends { t: number }>(
  xs: readonly T[],
  t: number,
): T | undefined {
  return xs[firstAfter(xs, t) - 1];
}

/**
 * The elements with from < x.t ≤ to, in order: `xs.filter((x) => x.t > from && x.t <= to)`.
 * @param xs ascending by t
 * @param from exclusive
 * @param to inclusive
 */
export function between<T extends { t: number }>(xs: readonly T[], from: number, to: number): T[] {
  return xs.slice(firstAfter(xs, from), firstAfter(xs, to));
}
