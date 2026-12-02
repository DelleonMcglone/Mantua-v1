/**
 * Task 023 — the periods P&L is reported over. All boundaries are UTC.
 *
 *   day        midnight to midnight
 *   NFL week   Tuesday 08:00 to the next Tuesday 08:00, so that a week's
 *              Thursday-to-Monday games fall in one period
 *   season     1 March to the next 1 March, named for the year it starts
 *   all        everything up to as_of
 *
 * A period that has not ended yet stops at as_of. Pure.
 */

export type PeriodKind = "day" | "nfl_week" | "season" | "all";
export interface Period {
  kind: PeriodKind;
  /** Start (exclusive of events at it) and end (inclusive), unix ms. */
  start: number;
  end: number;
  label: string;
}
const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** Tuesday 1970-01-06 08:00 UTC: every NFL week boundary is a whole number of weeks from it. */
const TUESDAY = 5 * DAY + 8 * 3_600_000;
const date = (t: number): string => new Date(t).toISOString().slice(0, 10);

/** The period of a kind that holds a time, before clipping. */
function bounds(kind: PeriodKind, t: number): Period {
  if (kind === "day") {
    const start = Math.floor(t / DAY) * DAY;
    return { kind, start, end: start + DAY, label: date(start) };
  }
  if (kind === "nfl_week") {
    const start = TUESDAY + Math.floor((t - TUESDAY) / WEEK) * WEEK;
    return { kind, start, end: start + WEEK, label: `NFL week from ${date(start)}` };
  }
  if (kind === "season") {
    const d = new Date(t);
    const year = d.getUTCMonth() >= 2 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
    return {
      kind,
      start: Date.UTC(year, 2, 1),
      end: Date.UTC(year + 1, 2, 1),
      label: `${String(year)} season`,
    };
  }
  return { kind, start: 0, end: t, label: "all time" };
}

/**
 * @param kind the kind of period
 * @param asOf unix ms
 * @returns the period holding as_of, ending at as_of when it is still open
 */
export function periodAt(kind: PeriodKind, asOf: number): Period {
  const p = bounds(kind, asOf);
  return { ...p, end: Math.min(p.end, asOf) };
}

/**
 * @param kind day, NFL week or season
 * @param from the first time to cover
 * @param to the last (as_of)
 * @returns every period from the one holding `from` to the one holding `to`, the last ending at `to`
 */
export function periodsBetween(kind: PeriodKind, from: number, to: number): Period[] {
  if (kind === "all" || from > to) return [periodAt(kind, to)];
  const out: Period[] = [];
  for (let p = bounds(kind, from); p.start < to; p = bounds(kind, p.end)) {
    out.push({ ...p, end: Math.min(p.end, to) });
    if (out.length > 5_000) break;
  }
  return out;
}
