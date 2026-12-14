/**
 * Past games for a schedule league (P2): the same feed and the same store
 * as the daily pass, asked for dates the daily pass does not cover.
 *
 * It only stores games. It never touches a league's season dates, its
 * season state or its next opening, so a backfill cannot change what a
 * page says about today. Each run is bounded (`HISTORY_MAX_CALLS`) and is
 * started by hand; nothing schedules it.
 *
 * How a league is asked, measured against the feed on 2026-12-14:
 * - month leagues (pro leagues, soccer): one call per month, past seasons
 *   included;
 * - day leagues (college basketball): one call per day, because a month
 *   holds more games than one response returns;
 * - week leagues (college football): by season year, season type and week,
 *   because that feed ignores a date inside the current season.
 */
import type { ScheduleEvent, ScheduleFeed, ScheduleQuery } from "./espn-schedule.ts";
import type { RegistryLeague } from "./registry.ts";
import type { ScheduleStore } from "./sync.ts";

/** The most feed calls one run makes: a month of days, with room. */
export const HISTORY_MAX_CALLS = 45;
/** College football: regular-season weeks asked, then the postseason. */
const FOOTBALL_WEEKS = 16;

export type HistoryRange =
  /** Inclusive months, `YYYYMM`. */
  | { kind: "months"; from: string; to: string }
  /** A season by its year, for a weekly league. */
  | { kind: "season"; year: string };

export class HistoryRangeError extends Error {}

const MONTH = /^(\d{4})(0[1-9]|1[0-2])$/;

function monthIndex(yyyymm: string): number {
  const m = MONTH.exec(yyyymm);
  if (!m) throw new HistoryRangeError("Months are written YYYYMM.");
  return Number(m[1]) * 12 + Number(m[2]) - 1;
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** The feed questions that cover `range` for `league`. Throws
 *  `HistoryRangeError` when the range does not fit the league or one run. */
export function historyQueries(league: RegistryLeague, range: HistoryRange): ScheduleQuery[] {
  if (league.fetch === "none") {
    throw new HistoryRangeError(`${league.displayName} games are not stored by this sync.`);
  }
  if (league.fetch === "week") {
    if (range.kind !== "season" || !/^\d{4}$/.test(range.year)) {
      throw new HistoryRangeError(`${league.displayName} history is asked by season: season=YYYY.`);
    }
    const out: ScheduleQuery[] = [];
    for (let week = 1; week <= FOOTBALL_WEEKS; week++) {
      out.push({ dates: range.year, seasontype: "2", week: String(week) });
    }
    out.push({ dates: range.year, seasontype: "3", week: "1" });
    return out;
  }
  if (range.kind !== "months") {
    throw new HistoryRangeError(`${league.displayName} history is asked by month: from=YYYYMM.`);
  }
  const first = monthIndex(range.from);
  const last = monthIndex(range.to);
  if (last < first) throw new HistoryRangeError("The range ends before it starts.");
  const out: ScheduleQuery[] = [];
  for (let i = first; i <= last; i++) {
    const year = Math.floor(i / 12);
    const month = (i % 12) + 1;
    if (league.fetch === "month") {
      out.push({ dates: `${String(year)}${pad(month)}` });
      continue;
    }
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    for (let d = 1; d <= days; d++) out.push({ dates: `${String(year)}${pad(month)}${pad(d)}` });
  }
  if (out.length > HISTORY_MAX_CALLS) {
    throw new HistoryRangeError(
      league.fetch === "day"
        ? `${league.displayName} is read a day at a time: ask for one month per run.`
        : `Ask for at most ${String(HISTORY_MAX_CALLS)} months per run.`,
    );
  }
  return out;
}

export interface HistoryResult {
  league: string;
  calls: number;
  failedCalls: number;
  games: number;
  inserted: number;
  updated: number;
  /** The first and last start among the games read, ISO UTC. */
  from: string | null;
  to: string | null;
}

/**
 * Read `range` and store its games. A call that fails, or that the feed
 * answers from a stale copy, is counted and skipped: the rest is still
 * stored, and the run can be repeated safely (the store rewrites only
 * rows that changed).
 */
export async function runHistory(
  feed: ScheduleFeed,
  store: Pick<ScheduleStore, "upsertGames">,
  league: RegistryLeague,
  range: HistoryRange,
): Promise<HistoryResult> {
  const queries = historyQueries(league, range);
  const games = new Map<string, ScheduleEvent>();
  let failedCalls = 0;
  for (const query of queries) {
    try {
      const read = await feed.read(league, query);
      if (read.delayed) throw new Error("delayed");
      for (const e of read.events) games.set(e.providerEventId, e);
    } catch {
      failedCalls += 1;
    }
  }
  const counts = await store.upsertGames(league, [...games.values()]);
  let first: number | null = null;
  let last: number | null = null;
  for (const e of games.values()) {
    if (first === null || e.startsAt < first) first = e.startsAt;
    if (last === null || e.startsAt > last) last = e.startsAt;
  }
  return {
    league: league.leagueId,
    calls: queries.length,
    failedCalls,
    games: games.size,
    inserted: counts.inserted,
    updated: counts.updated,
    from: first === null ? null : new Date(first * 1000).toISOString(),
    to: last === null ? null : new Date(last * 1000).toISOString(),
  };
}
