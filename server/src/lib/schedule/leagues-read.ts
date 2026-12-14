/**
 * The registry as the app sees it: every league with its season state,
 * its next game and, between seasons, when it comes back.
 *
 * Season availability and market availability are separate facts here on
 * purpose: `seasonStatus` says whether games are being played,
 * `marketsEnabled` says whether Mantua runs a market on them. An active
 * league with no market is the normal case for every league but the NFL.
 */
import type { LeagueSeasonRow } from "../../db/schema/league-seasons.ts";
import {
  OFFICIAL_OPENINGS,
  officialOpening,
  SAME_DAY_MS,
  type OfficialOpening,
} from "./official-dates.ts";
import { LEAGUE_REGISTRY, type RegistryLeague, type SeasonStatus } from "./registry.ts";
import { deriveSeasonState, type SeasonCalendar } from "./season-state.ts";
import { factsFromRow } from "./store.ts";
import type { GameWindow } from "./sync.ts";

export interface PublicLeague {
  leagueId: string;
  sportId: string;
  group: string | null;
  displayName: string;
  navigationType: string;
  dataProvider: string;
  marketsEnabled: boolean;
  seasonStatus: SeasonStatus;
  /** The feed's name for the season in `seasonStartDate`..`seasonEndDate`. */
  currentSeason: string | null;
  seasonStartDate: string | null;
  seasonEndDate: string | null;
  /** The next game known, ISO 8601 UTC. */
  nextGameAt: string | null;
  nextSeason: string | null;
  /** The next season's first game that is not an exhibition, ISO UTC. */
  nextSeasonStartDate: string | null;
  /** True only for a date checked against the league's own announcement. */
  dateConfirmed: boolean;
  dateSource: string | null;
  lastUpdated: string | null;
  /** Game days, or weeks and rounds. Only on a single-league read. */
  calendar?: SeasonCalendar;
  /** The first and last start among the stored games, ISO UTC: the dates a
   *  page can show. Only on a single-league read that has games. */
  gamesFrom?: string;
  gamesTo?: string;
  /** Between seasons, on a single-league read: the days of the season
   *  just played that have a finished game stored, ms epoch. */
  pastGameDays?: number[];
}

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export function publicLeague(
  league: RegistryLeague,
  row: LeagueSeasonRow | undefined,
  window: GameWindow | undefined,
  now: number,
  withCalendar: boolean,
  officials: readonly OfficialOpening[] = OFFICIAL_OPENINGS,
): PublicLeague {
  const state = deriveSeasonState({
    facts: row ? factsFromRow(row) : null,
    now,
    nextGameAt: window?.nextGameAt ?? null,
    liveNow: window?.liveNow ?? false,
    breakDays: league.breakDays,
  });
  // The stored opener only describes the future: once the date has passed
  // the league is playing and the daily sync clears it.
  const opener =
    row?.nextSeasonStartsAt && row.nextSeasonStartsAt.getTime() > now
      ? row.nextSeasonStartsAt
      : null;
  // A date read on the league's own site is the one shown as confirmed. The
  // feed's kickoff time is kept when it names the same day; when the feed
  // has no date, or a different one, the announced date is shown.
  const official = officialOpening(league.leagueId, now, officials);
  const officialAt = official ? Date.parse(official.startsAt) : null;
  const agrees =
    opener !== null &&
    officialAt !== null &&
    Math.abs(opener.getTime() - officialAt) <= SAME_DAY_MS;
  const shown = official && officialAt !== null && !agrees ? new Date(officialAt) : opener;
  return {
    leagueId: league.leagueId,
    sportId: league.sportId,
    group: league.group ?? null,
    displayName: league.displayName,
    navigationType: league.navigationType,
    dataProvider: league.dataProvider,
    marketsEnabled: league.marketsEnabled,
    seasonStatus: state.status,
    currentSeason: row?.season ?? null,
    seasonStartDate: iso(row?.seasonStartsAt),
    seasonEndDate: iso(row?.seasonEndsAt),
    nextGameAt: state.nextGameAt === null ? null : new Date(state.nextGameAt).toISOString(),
    nextSeason: official ? official.season : opener ? (row?.nextSeasonLabel ?? null) : null,
    nextSeasonStartDate: iso(shown),
    dateConfirmed: official !== null || (opener !== null && row?.nextDateConfirmed === true),
    dateSource: official ? official.source : opener ? (row?.nextDateSource ?? null) : null,
    lastUpdated: iso(row?.factsFetchedAt),
    ...(withCalendar && row ? { calendar: row.calendar } : {}),
  };
}

export function publicLeagues(
  rows: ReadonlyMap<string, LeagueSeasonRow>,
  windows: ReadonlyMap<string, GameWindow>,
  now: number,
  only?: string,
  stored?: { from: number; to: number } | null,
): PublicLeague[] {
  return LEAGUE_REGISTRY.filter((l) => only === undefined || l.leagueId === only).map((l) => ({
    ...publicLeague(l, rows.get(l.leagueId), windows.get(l.leagueId), now, only !== undefined),
    ...(only !== undefined && stored
      ? {
          gamesFrom: new Date(stored.from).toISOString(),
          gamesTo: new Date(stored.to).toISOString(),
        }
      : {}),
  }));
}
