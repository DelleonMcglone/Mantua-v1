/**
 * Task 001 (D-152) — which historical snapshots a season's backfill asks for.
 *
 * A sport-level snapshot covers every game the books are quoting at that
 * instant, so the plan is per season, not per game: a daily grid (the
 * openers and the week's drift) from `leadDays` before the first kickoff to
 * the last, plus, for every distinct kickoff slot, T−24 h, T−6 h, T−1 h and
 * T−5 min (the closing line). Games sharing a slot share those calls.
 * Timestamps are unix ms, sorted, unique. Pure.
 */

const H = 3_600_000;
const D = 24 * H;

/** Offsets before each kickoff slot: 24 h, 6 h, 1 h, 5 min. */
export const SLOT_OFFSETS_MS: readonly number[] = [24 * H, 6 * H, H, 5 * 60_000];

export interface SnapshotPlanOptions {
  /** Days before the first kickoff the daily grid starts (default 7). */
  leadDays?: number;
  /** UTC hour of the daily grid; null disables the grid (default 16). */
  dailyHourUtc?: number | null;
  offsetsMs?: readonly number[];
}

/**
 * Plan the snapshot timestamps for one season.
 * @param kickoffsMs every game's canonical kickoff, duplicates allowed
 * @returns ascending, unique unix-ms timestamps to request
 */
export function planSeasonSnapshots(
  kickoffsMs: readonly number[],
  opts: SnapshotPlanOptions = {},
): number[] {
  if (kickoffsMs.length === 0) return [];
  const leadDays = opts.leadDays ?? 7;
  const dailyHourUtc = opts.dailyHourUtc === undefined ? 16 : opts.dailyHourUtc;
  const offsets = opts.offsetsMs ?? SLOT_OFFSETS_MS;
  const out = new Set<number>();
  for (const k of new Set(kickoffsMs)) for (const o of offsets) out.add(k - o);
  if (dailyHourUtc !== null) {
    const first = Math.min(...kickoffsMs) - leadDays * D;
    const last = Math.max(...kickoffsMs);
    const start = Date.UTC(
      new Date(first).getUTCFullYear(),
      new Date(first).getUTCMonth(),
      new Date(first).getUTCDate(),
      dailyHourUtc,
    );
    for (let t = start; t <= last; t += D) out.add(t);
  }
  return [...out].sort((a, b) => a - b);
}
