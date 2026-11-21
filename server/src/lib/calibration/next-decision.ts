/**
 * When the live recorder should next wake up: the earliest decision time
 * (kickoff − 24 h or kickoff − 1 h, the offsets of live.ts, unchanged)
 * strictly after the last one handled and no later than the end of the
 * run's wait. The hourly run sleeps until it, so a forecast is recorded
 * minutes after its window opens instead of whenever the trigger happens to
 * fire. Scheduling only: which games are due, and what is recorded, stay
 * live.ts's `dueDecisions`. Pure.
 */

import { DECISION_OFFSET_MS, type ScheduledGame } from "./live.ts";

/**
 * @param games unplayed games of the season
 * @param afterMs decision times at or before it are handled already
 * @param untilMs the latest decision time worth waiting for (inclusive)
 * @returns the earliest decision time in (afterMs, untilMs], or null
 */
export function nextDecisionTime(
  games: readonly ScheduledGame[],
  afterMs: number,
  untilMs: number,
): number | null {
  const offsets = Object.values(DECISION_OFFSET_MS);
  let best: number | null = null;
  for (const g of games)
    for (const offset of offsets) {
      const t = g.kickoffMs - offset;
      if (t > afterMs && t <= untilMs && (best === null || t < best)) best = t;
    }
  return best;
}
