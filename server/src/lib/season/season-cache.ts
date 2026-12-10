/**
 * Task 115 — a season's rows, reused per instance for a while. A slate
 * scan builds one brief per game and every brief reads the same season,
 * so one read serves them all. A failed read is not kept, and a stale
 * failure never evicts a fresher entry. Pure apart from the read it wraps.
 */
import type { SeasonRows } from "./season-analysis.ts";

/**
 * @param read the real read of one season's rows
 * @param ttlMs how long one read is reused
 * @returns the memoised read; `nowMs` defaults to the clock
 */
export function makeSeasonCache(
  read: (season: number) => Promise<SeasonRows>,
  ttlMs: number,
): (season: number, nowMs?: number) => Promise<SeasonRows> {
  const memo = new Map<number, { at: number; rows: Promise<SeasonRows> }>();
  return (season, nowMs = Date.now()) => {
    const hit = memo.get(season);
    if (hit && nowMs - hit.at < ttlMs) return hit.rows;
    const rows = read(season);
    memo.set(season, { at: nowMs, rows });
    rows.catch(() => {
      if (memo.get(season)?.rows === rows) memo.delete(season);
    });
    return rows;
  };
}
