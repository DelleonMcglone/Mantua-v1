/**
 * Task 001 (D-152) — look-ahead protection, as pure selectors.
 *
 * A consensus row is available to a query at time `asOf` only when its own
 * `as_of` is at or before that time AND before the game's kickoff. The
 * second half is what keeps in-play prices out of every "pre-game" answer,
 * including a backtest that asks about a game after it has started. The
 * closing consensus is the last pre-kickoff row, the opening the first.
 * `read.ts` applies the same two-part predicate in SQL; these are the rules
 * the tests pin down, and what the report and the join use in memory.
 */

export interface AsOfRow {
  /** The snapshot time the value was observed at, unix ms. */
  asOfMs: number;
  /** The canonical kickoff, unix ms. */
  kickoffMs: number;
}

/** Rows strictly before kickoff, oldest first. */
export function preKickoff<T extends AsOfRow>(rows: readonly T[]): T[] {
  return rows.filter((r) => r.asOfMs < r.kickoffMs).sort((a, b) => a.asOfMs - b.asOfMs);
}

/**
 * The consensus a caller at `asOfMs` was allowed to see.
 * @param rows every consensus row for one game, any order
 * @param asOfMs the query time, unix ms
 * @returns the latest row with `as_of ≤ asOfMs` and `as_of < kickoff`, or null
 */
export function consensusAsOf<T extends AsOfRow>(rows: readonly T[], asOfMs: number): T | null {
  let best: T | null = null;
  for (const r of preKickoff(rows)) {
    if (r.asOfMs <= asOfMs) best = r;
    else break;
  }
  return best;
}

/** The last pre-kickoff row, or null when the game has none. */
export function closingConsensus<T extends AsOfRow>(rows: readonly T[]): T | null {
  const pre = preKickoff(rows);
  return pre.length > 0 ? pre[pre.length - 1] : null;
}

/** The first pre-kickoff row, or null. */
export function openingConsensus<T extends AsOfRow>(rows: readonly T[]): T | null {
  return preKickoff(rows)[0] ?? null;
}
