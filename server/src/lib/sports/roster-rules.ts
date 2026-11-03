/**
 * Task 084 — two roster rules the estimator's inputs depend on. Pure.
 *
 * 1. Preseason finals never count: the record, form, margin and
 *    head-to-head inputs are regular-season facts. An event whose season
 *    type the feed did not state is kept (null is "unknown", not
 *    "preseason").
 * 2. The starting quarterback is the team's quarterback with the most
 *    passing volume in the provider's season stats. When no quarterback on
 *    the roster carries a passing stat, the answer is null — unknown — and
 *    the estimator's rule for unknown applies. Nothing is guessed.
 */

export interface SeasonedEvent {
  status: string;
  seasonType?: string | null;
}

export function regularSeasonFinals<T extends SeasonedEvent>(events: readonly T[]): T[] {
  return events.filter((e) => e.status === "final" && (e.seasonType ?? "regular") !== "preseason");
}

export interface RosterPlayer {
  id: string;
  position: string | null;
  status?: string;
  seasonStats?: unknown;
}

const PASSING_KEY = /pass(ing)?[_ ]?(att|attempts|yds|yards|cmp|completions)/i;

/** The largest passing-volume figure in a player's stat map, any season. */
export function passingVolume(seasonStats: unknown): number | null {
  if (typeof seasonStats !== "object" || seasonStats === null) return null;
  let best: number | null = null;
  const visit = (v: unknown, key: string) => {
    if (typeof v === "number" && Number.isFinite(v) && PASSING_KEY.test(key)) {
      best = best === null ? v : Math.max(best, v);
      return;
    }
    if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) visit(x, k);
    }
  };
  visit(seasonStats, "");
  return best;
}

export function starterQuarterbackId(roster: readonly RosterPlayer[]): string | null {
  let bestId: string | null = null;
  let bestVol = -1;
  for (const p of roster) {
    if ((p.position ?? "").toUpperCase() !== "QB") continue;
    const vol = passingVolume(p.seasonStats);
    if (vol !== null && vol > bestVol) {
      bestVol = vol;
      bestId = p.id;
    }
  }
  return bestId;
}
