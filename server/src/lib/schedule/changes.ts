/**
 * Which schedule changes a sync pass brings: a game whose start moved, a
 * game postponed or cancelled, a postponed game that is back on.
 *
 * Pure. The store reads the rows as they stand, asks this what changed,
 * writes the games, and appends the changes to `schedule_changes`.
 */
import type { ScheduleEvent } from "./espn-schedule.ts";

export type ScheduleChangeKind = "rescheduled" | "postponed" | "cancelled" | "resumed";

/** A stored game as it stood before the pass. */
export interface StoredGame {
  providerEventId: string;
  startsAt: number;
  status: string;
  homeTeamKey: string | null;
  awayTeamKey: string | null;
  /** True when the stored start was a placeholder (time not announced). */
  timeTbd?: boolean | null;
}

export interface ScheduleChange {
  providerEventId: string;
  kind: ScheduleChangeKind;
  /** ms epoch */
  oldStartsAt: number;
  newStartsAt: number;
  oldStatus: string;
  newStatus: string;
}

/**
 * A start that moves by less than this is the feed tidying a time, not a
 * reschedule worth a log line.
 */
export const RESCHEDULE_MIN_MS = 10 * 60_000;

const OFF = new Set(["postponed", "cancelled"]);

/** A placeholder start and the time later announced for the same day are
 *  under a day apart; further than this the game's day moved too. */
const SAME_DAY_MS = 24 * 60 * 60_000;

export function diffSchedule(
  stored: ReadonlyMap<string, StoredGame>,
  incoming: readonly ScheduleEvent[],
): ScheduleChange[] {
  const out: ScheduleChange[] = [];
  for (const event of incoming) {
    const before = stored.get(event.providerEventId);
    // A new game is not a change, and neither is a status the feed did not
    // make clear: the store keeps the old status for those.
    if (!before || event.status === "unknown") continue;
    // The store leaves a row with different sides untouched, so nothing
    // about it changes.
    if (before.homeTeamKey !== event.home.key || before.awayTeamKey !== event.away.key) continue;
    const newStartsAt = event.startsAt * 1000;
    const base = {
      providerEventId: event.providerEventId,
      oldStartsAt: before.startsAt,
      newStartsAt,
      oldStatus: before.status,
      newStatus: event.status,
    };
    if (
      event.status !== before.status &&
      (event.status === "postponed" || event.status === "cancelled")
    ) {
      out.push({ ...base, kind: event.status });
      continue;
    }
    if (
      OFF.has(before.status) &&
      (event.status === "scheduled" || event.status === "in_progress")
    ) {
      out.push({ ...base, kind: "resumed" });
      continue;
    }
    // A time announced for a game that had none is not a move, as long
    // as the game stays on its day.
    if (before.timeTbd === true && Math.abs(newStartsAt - before.startsAt) < SAME_DAY_MS) continue;
    // A moved start only means something for a game still to be played.
    if (
      before.status === "scheduled" &&
      event.status === "scheduled" &&
      Math.abs(newStartsAt - before.startsAt) >= RESCHEDULE_MIN_MS
    ) {
      out.push({ ...base, kind: "rescheduled" });
    }
  }
  return out;
}
