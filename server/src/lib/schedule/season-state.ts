/**
 * Where a league sits in its year, derived from what the feed published.
 *
 * Pure: the same facts and the same clock always give the same state, so a
 * league moves between states on its own as time passes and the daily sync
 * refreshes the facts. Nothing here is set by hand.
 *
 * The states (owner's spec, 2026-12-13):
 *  - ACTIVE            games are being played on the normal rhythm
 *  - PRESEASON         exhibition games before the season proper
 *  - POSTSEASON        playoffs, bowls, a cup final
 *  - SEASON_BREAK      mid-season, but the next game is further away than
 *                      the league's usual gap (all-star week, winter break)
 *  - OFFSEASON         the season is over, or the next one has not begun
 *  - SCHEDULE_PENDING  a season is expected but no game is listed yet
 *  - DATA_UNAVAILABLE  the feed has not been read, or not for days
 *
 * A state says nothing about markets. An ACTIVE league can have no market
 * at all: market availability is a separate fact (registry.ts).
 */
import type { SeasonStatus } from "./registry.ts";

export type SeasonPhase = "preseason" | "regular" | "postseason" | "offseason";

export interface CalendarEntry {
  label: string;
  /** The feed's own date text, e.g. "Sep 8-Jan 27". */
  detail?: string;
  /** The feed's id for the entry (a week number, a round number). */
  value?: string;
  startsAt: number;
  endsAt: number;
}

export interface CalendarSection {
  label: string;
  /** Null when the feed does not type the section (a cup's single block). */
  phase: SeasonPhase | null;
  value?: string;
  startsAt: number;
  endsAt: number;
  entries: CalendarEntry[];
}

/**
 * A season's calendar as the feed gives it. Daily leagues list every day
 * with a game; weekly leagues and cups list sections (preseason, regular
 * season, postseason) made of weeks or rounds. All times are ms epoch UTC.
 */
export type SeasonCalendar =
  | { kind: "days"; days: number[] }
  | { kind: "sections"; sections: CalendarSection[] }
  | { kind: "none" };

export interface SeasonFacts {
  /** The feed's name for the season, e.g. "2026" or "2026-27 LALIGA". */
  seasonLabel: string;
  seasonYear: number | null;
  startsAt: number | null;
  endsAt: number | null;
  /** The phase the feed reported when it was read. */
  phase: SeasonPhase | null;
  /** The feed's own name for that phase, e.g. "Sprint Season". */
  typeName: string | null;
  calendar: SeasonCalendar;
  /** When the feed was last read successfully, ms epoch. */
  fetchedAt: number;
}

export interface SeasonStateInput {
  facts: SeasonFacts | null;
  now: number;
  /** The earliest stored game that is not over yet, ms epoch. */
  nextGameAt: number | null;
  /** A stored game is in progress right now. */
  liveNow: boolean;
  /** The league's usual longest gap between game days (registry.ts). */
  breakDays: number;
}

export interface SeasonState {
  status: SeasonStatus;
  /** The next game day known, from stored games or the calendar. */
  nextGameAt: number | null;
}

const DAY_MS = 86_400_000;
/** Facts older than this are not trusted to describe today. */
export const FACTS_STALE_MS = 3 * DAY_MS;
/** A calendar day is the feed's midnight Eastern; its last game can end
 *  well into the next UTC day. */
const GAME_DAY_SPAN_MS = 30 * 60 * 60_000;

/** The calendar's next game day that is not over, or null. Sections carry
 *  no game days, so only a day calendar answers. */
function nextCalendarDay(calendar: SeasonCalendar, now: number): number | null {
  if (calendar.kind !== "days") return null;
  let best: number | null = null;
  for (const d of calendar.days) {
    if (d + GAME_DAY_SPAN_MS > now && (best === null || d < best)) best = d;
  }
  return best;
}

/** Sections that are part of a season (the feed's "Off Season" is not). */
function playingSections(calendar: SeasonCalendar): CalendarSection[] {
  return calendar.kind === "sections"
    ? calendar.sections.filter((s) => s.phase !== "offseason")
    : [];
}

/** When the calendar's first game day or section begins, or null. */
function calendarStart(calendar: SeasonCalendar): number | null {
  if (calendar.kind === "days") return calendar.days.length > 0 ? Math.min(...calendar.days) : null;
  const sections = playingSections(calendar);
  return sections.length > 0 ? Math.min(...sections.map((s) => s.startsAt)) : null;
}

/** When the calendar's last game day or section is over, or null. */
function calendarEnd(calendar: SeasonCalendar): number | null {
  if (calendar.kind === "days") {
    return calendar.days.length > 0 ? Math.max(...calendar.days) + GAME_DAY_SPAN_MS : null;
  }
  const sections = playingSections(calendar);
  return sections.length > 0 ? Math.max(...sections.map((s) => s.endsAt)) : null;
}

/** The phase at `now`: the section the clock is in when the calendar has
 *  typed sections, else what the feed reported when it was read. */
function phaseAt(facts: SeasonFacts, now: number): SeasonPhase | null {
  if (facts.calendar.kind === "sections") {
    const current = facts.calendar.sections.find((s) => now >= s.startsAt && now < s.endsAt);
    if (current?.phase) return current.phase;
  }
  return facts.phase;
}

export function deriveSeasonState(input: SeasonStateInput): SeasonState {
  const { facts, now, liveNow } = input;
  if (!facts || now - facts.fetchedAt > FACTS_STALE_MS) {
    return { status: "DATA_UNAVAILABLE", nextGameAt: input.nextGameAt };
  }
  // Stored games are exact kickoffs; the calendar only knows the day.
  const nextGameAt = input.nextGameAt ?? nextCalendarDay(facts.calendar, now);
  const phase = phaseAt(facts, now);
  const end = calendarEnd(facts.calendar);

  // Over: the feed's season window has closed, the feed says off-season,
  // or the calendar has run out and no game is left to play.
  const over =
    !liveNow &&
    ((facts.endsAt !== null && now > facts.endsAt) ||
      phase === "offseason" ||
      (end !== null && now > end && input.nextGameAt === null));
  if (over) return { status: "OFFSEASON", nextGameAt };

  if (nextGameAt === null && !liveNow) return { status: "SCHEDULE_PENDING", nextGameAt };

  // The feed's season window opens months before the first game (a soccer
  // season "starts" on June 1), so the calendar decides whether it began.
  const start = calendarStart(facts.calendar) ?? facts.startsAt;
  const started = liveNow || (start !== null && now >= start);
  if (!started) return { status: "OFFSEASON", nextGameAt };

  if (phase === "preseason") return { status: "PRESEASON", nextGameAt };
  if (phase === "postseason") return { status: "POSTSEASON", nextGameAt };
  if (!liveNow && nextGameAt !== null && nextGameAt - now > input.breakDays * DAY_MS) {
    return { status: "SEASON_BREAK", nextGameAt };
  }
  return { status: "ACTIVE", nextGameAt };
}
