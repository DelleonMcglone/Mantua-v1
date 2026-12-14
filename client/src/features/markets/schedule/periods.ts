/**
 * The steps a schedule league's page moves through: single days for the
 * daily leagues, matchdays for domestic soccer, weeks for college
 * football, rounds for a cup. All built from the calendar the schedule
 * feed publishes, so the page only offers steps that exist.
 *
 * Pure: no React, no fetch.
 */
import type { LeagueInfo, SeasonCalendar } from "./league-info.ts";

export interface Period {
  key: string;
  label: string;
  /** Games starting in `[start, endExclusive)` belong to the period, ms epoch. */
  start: number;
  endExclusive: number;
}

const DAY_MS = 86_400_000;
/** The slate route refuses ranges over 31 days; longer rounds are split. */
const MAX_PERIOD_MS = 28 * DAY_MS;
/** The feed's days run on the US Eastern clock; labels follow it so a
 *  step's name is the same for every viewer. */
export const FEED_ZONE = "America/New_York";

function dayLabel(ms: number, locale?: string): string {
  return new Date(ms).toLocaleDateString(locale, {
    timeZone: FEED_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function shortDay(ms: number, locale?: string): string {
  return new Date(ms).toLocaleDateString(locale, {
    timeZone: FEED_ZONE,
    month: "short",
    day: "numeric",
  });
}

function monthLabel(ms: number, locale?: string): string {
  return new Date(ms).toLocaleDateString(locale, { timeZone: FEED_ZONE, month: "long" });
}

/** One period per game day. A feed day starts at its stamp and runs a day. */
export function dayPeriods(days: readonly number[], locale?: string): Period[] {
  return [...days]
    .sort((a, b) => a - b)
    .map((d) => ({
      key: `d${String(d)}`,
      label: dayLabel(d, locale),
      start: d,
      endExclusive: d + DAY_MS,
    }));
}

/**
 * Soccer matchdays: game days on consecutive dates are one step (a
 * Friday to Monday round), capped at `maxDays` so a festive run of daily
 * fixtures still splits. The feed carries no matchweek number, so a step
 * is named by its dates.
 */
export function matchdayPeriods(days: readonly number[], maxDays = 4, locale?: string): Period[] {
  const sorted = [...days].sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const d of sorted) {
    const run = runs.at(-1);
    const last = run?.at(-1);
    // 1.5 days: consecutive dates, with room for a daylight-saving shift.
    if (run && last !== undefined && d - last <= 1.5 * DAY_MS && run.length < maxDays) run.push(d);
    else runs.push([d]);
  }
  return runs.map((run) => {
    const first = run[0] ?? 0;
    const last = run.at(-1) ?? first;
    return {
      key: `m${String(first)}`,
      label:
        run.length === 1
          ? dayLabel(first, locale)
          : `${shortDay(first, locale)} – ${shortDay(last, locale)}`,
      start: first,
      endExclusive: last + DAY_MS,
    };
  });
}

/** The start of the Eastern month after the one `ms` is in. */
function nextMonthStart(ms: number): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: FEED_ZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date(ms));
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  // Noon UTC on the 1st is the 1st in Eastern too; back up to that day's
  // Eastern midnight (05:00 UTC in winter; an hour's slack is harmless).
  return Date.UTC(month === 12 ? year + 1 : year, month === 12 ? 0 : month, 1, 5);
}

/**
 * Weeks and rounds from a section calendar. An entry longer than four
 * weeks (a cup's league phase, bowl season) is split by month, since one
 * read cannot cover it.
 */
export function sectionPeriods(
  calendar: Extract<SeasonCalendar, { kind: "sections" }>,
  locale?: string,
): Period[] {
  const out: Period[] = [];
  for (const section of calendar.sections) {
    if (section.phase === "offseason") continue;
    const entries =
      section.entries.length > 0
        ? section.entries
        : [{ label: section.label, startsAt: section.startsAt, endsAt: section.endsAt }];
    for (const entry of entries) {
      if (entry.endsAt - entry.startsAt <= MAX_PERIOD_MS) {
        out.push({
          key: `s${String(entry.startsAt)}-${entry.label}`,
          label: entry.label,
          start: entry.startsAt,
          endExclusive: entry.endsAt,
        });
        continue;
      }
      let from = entry.startsAt;
      while (from < entry.endsAt) {
        const to = Math.min(nextMonthStart(from), entry.endsAt);
        out.push({
          key: `s${String(from)}-${entry.label}`,
          label: `${entry.label}, ${monthLabel(from, locale)}`,
          start: from,
          endExclusive: to,
        });
        from = to;
      }
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** With no calendar at all: this week and the three after, Sunday to
 *  Saturday in the viewer's own time, like the NFL page. */
export function rollingWeeks(now: number, locale?: string): Period[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - start.getDay());
  const out: Period[] = [];
  for (let i = -1; i <= 3; i++) {
    const s = new Date(start);
    s.setDate(start.getDate() + i * 7);
    const e = new Date(s);
    e.setDate(s.getDate() + 7);
    const last = new Date(e.getTime() - DAY_MS);
    out.push({
      key: `w${String(s.getTime())}`,
      label:
        i === 0
          ? "This week"
          : i === -1
            ? "Last week"
            : `${s.toLocaleDateString(locale, { month: "short", day: "numeric" })} – ${last.toLocaleDateString(locale, { month: "short", day: "numeric" })}`,
      start: s.getTime(),
      endExclusive: e.getTime(),
    });
  }
  return out;
}

/** A league's steps, from its calendar and how it is navigated. */
export function buildPeriods(
  info: Pick<LeagueInfo, "calendar" | "sportId" | "gamesFrom" | "gamesTo">,
  now: number,
  locale?: string,
): Period[] {
  return loadedPeriods(calendarPeriods(info, now, locale), info);
}

function calendarPeriods(
  info: Pick<LeagueInfo, "calendar" | "sportId">,
  now: number,
  locale?: string,
): Period[] {
  const calendar = info.calendar;
  if (calendar?.kind === "days" && calendar.days.length > 0) {
    return info.sportId === "soccer"
      ? matchdayPeriods(calendar.days, 4, locale)
      : dayPeriods(calendar.days, locale);
  }
  if (calendar?.kind === "sections") {
    const periods = sectionPeriods(calendar, locale);
    if (periods.length > 0) return periods;
  }
  return rollingWeeks(now, locale);
}

/**
 * The steps the stored games cover. A season's calendar lists every game
 * day, but only the dates near today are stored, so a step outside them
 * would show an empty day that in fact had games. With nothing stored, or
 * a range that matches no step, every step stays.
 */
export function loadedPeriods(
  periods: readonly Period[],
  info: Pick<LeagueInfo, "gamesFrom" | "gamesTo">,
): Period[] {
  const from = info.gamesFrom ? Date.parse(info.gamesFrom) : Number.NaN;
  const to = info.gamesTo ? Date.parse(info.gamesTo) : Number.NaN;
  if (!Number.isFinite(from) || !Number.isFinite(to)) return [...periods];
  const kept = periods.filter((p) => p.endExclusive > from && p.start <= to);
  return kept.length > 0 ? kept : [...periods];
}

/**
 * Between seasons: the steps of the season just played, oldest first,
 * built from the days that have a finished game stored. Not from the
 * feed's calendar: by then the feed has moved on to next season's. Empty
 * when nothing is stored, so the page offers nothing it cannot show.
 */
export function pastPeriods(
  info: Pick<LeagueInfo, "sportId" | "pastGameDays">,
  now: number,
  locale?: string,
): Period[] {
  const days = (info.pastGameDays ?? []).filter((d) => Number.isFinite(d) && d <= now);
  if (days.length === 0) return [];
  return info.sportId === "soccer" ? matchdayPeriods(days, 4, locale) : dayPeriods(days, locale);
}

/**
 * The step a page opens on: the one the clock is in, else the next one,
 * else the last. On a season break the next game decides, so the page
 * opens where play resumes instead of on an empty stretch.
 */
export function defaultPeriod(
  periods: readonly Period[],
  info: Pick<LeagueInfo, "seasonStatus" | "nextGameAt">,
  now: number,
): Period | null {
  if (periods.length === 0) return null;
  const next = info.nextGameAt ? Date.parse(info.nextGameAt) : Number.NaN;
  const target = info.seasonStatus === "SEASON_BREAK" && Number.isFinite(next) ? next : now;
  return periods.find((p) => p.endExclusive > target) ?? periods.at(-1) ?? null;
}

/**
 * What the button back to the page's opening step says: "Today" or "This
 * week" when that step holds the present moment, "Current matchday" or
 * "Current round" for the other units, and "Next games" when the opening
 * step is ahead of now (a league on a break opens where play resumes).
 */
export function homeLabel(unit: string, home: Period, now: number): string {
  if (now < home.start) return "Next games";
  if (now >= home.endExclusive) return "Latest games";
  if (unit === "day") return "Today";
  if (unit === "week") return "This week";
  return `Current ${unit}`;
}

/** The step a moment falls in, or null when no step covers it (a game
 *  outside the stored dates, or between two rounds). */
export function periodAt(periods: readonly Period[], ms: number): Period | null {
  return periods.find((p) => ms >= p.start && ms < p.endExclusive) ?? null;
}

function ymdUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10).replaceAll("-", "");
}

/** The slate route's `?dates=` for a period: the UTC days that cover it
 *  (the route's end day is inclusive). The page filters back to the period. */
export function periodDates(period: Period): string {
  return `${ymdUtc(period.start)}-${ymdUtc(period.endExclusive - 1)}`;
}
