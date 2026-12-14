/**
 * "Today's League Matches" for the home page: how many games each league,
 * the NFL included, has on the reader's day, how many are being played or finished,
 * and when the next one starts. Counts and times only: no teams, no
 * scores, and nothing that reads as a price or a forecast.
 *
 * The day is the reader's, not the server's, so the page sends the start
 * of its local day and the read covers the 24 hours from it.
 */
import { LEAGUE_REGISTRY } from "./registry.ts";
import type { DayCountRow } from "./store.ts";

const DAY_MS = 86_400_000;
const QUARTER_HOUR_MS = 900_000;
/** How far from now a day may start: yesterday through tomorrow covers
 *  every timezone's "today". */
const MAX_OFFSET_MS = 2 * DAY_MS;

export interface TodayLeague {
  leagueId: string;
  displayName: string;
  sportId: string;
  games: number;
  live: number;
  finals: number;
  /** ISO 8601 UTC. */
  firstStartsAt: string;
  nextStartsAt: string | null;
}

/**
 * The start of the reader's day from `?from=` (ms epoch). Every timezone
 * is a whole number of quarter hours from UTC, so a local midnight always
 * falls on one; anything else, or a day far from now, is refused. That
 * also bounds how many different windows can be asked for.
 */
export function parseDayStart(raw: unknown, now: number): number | null {
  if (typeof raw !== "string" || !/^\d{12,14}$/.test(raw)) return null;
  const from = Number(raw);
  if (from % QUARTER_HOUR_MS !== 0) return null;
  return Math.abs(from - now) <= MAX_OFFSET_MS ? from : null;
}

/** The window's end: 24 hours on. */
export function dayEnd(from: number): number {
  return from + DAY_MS;
}

/** The counted rows as the page reads them, in the registry's order. */
export function todayLeagues(rows: readonly DayCountRow[]): TodayLeague[] {
  const byId = new Map(rows.map((r) => [r.leagueId, r]));
  const out: TodayLeague[] = [];
  for (const league of LEAGUE_REGISTRY) {
    const row = byId.get(league.leagueId);
    if (!row || row.games <= 0) continue;
    out.push({
      leagueId: league.leagueId,
      displayName: league.displayName,
      sportId: league.sportId,
      games: row.games,
      live: row.live,
      finals: row.finals,
      firstStartsAt: new Date(row.firstStartsAt).toISOString(),
      nextStartsAt: row.nextStartsAt === null ? null : new Date(row.nextStartsAt).toISOString(),
    });
  }
  return out;
}
