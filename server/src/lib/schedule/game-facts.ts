/**
 * What is known about a schedule league's game, from the games already
 * stored: where it is played, each side's recent results, and the two
 * sides' recent meetings.
 *
 * Facts only. There is no probability, no forecast and no opinion here:
 * no model is approved for any sport but the NFL, so the card says what
 * happened and nothing about what will. The results come from the stored
 * window (the dates the schedule sync has fetched), which is weeks, not a
 * season: `resultsSince` says how far back they go. A side's `record`
 * counts its stored results this season and says from when; nothing here
 * is called a season record, because nothing proves every game is stored.
 *
 * Pure: the store reads the rows, this arranges them.
 */
import { sanitizeProviderString } from "../sports/public-slate.ts";
import type { TeamStanding } from "./standings.ts";

/** A stored game, as the facts need it. Times are ms epoch. */
export interface FactsGame {
  providerEventId: string;
  startsAt: number;
  status: string;
  homeTeamKey: string | null;
  awayTeamKey: string | null;
  homeTeam: string;
  awayTeam: string;
  homeAbbreviation: string | null;
  awayAbbreviation: string | null;
  homeScore: number | null;
  awayScore: number | null;
  venueName: string | null;
  neutralSite: boolean | null;
  /** True while the start time is not announced. */
  timeTbd?: boolean | null;
  /** College: each side's national ranking for this game, 1 to 25. */
  homeRank?: number | null;
  awayRank?: number | null;
  /** The national networks showing the game in the United States. */
  broadcast?: string | null;
  /** Where a game being played stands, in the feed's short words. */
  liveDetail?: string | null;
  /** How a finished game ended, when past regular time ("Final/OT"). */
  finalDetail?: string | null;
  /** A tie settled by a penalty shootout: each side's shootout score. */
  homeShootout?: number | null;
  awayShootout?: number | null;
}

export interface TeamResult {
  /** ISO 8601 UTC. */
  date: string;
  /** The opponent's abbreviation, or its name when it has none. */
  opponent: string;
  /** True when the team was the home side. */
  home: boolean;
  teamScore: number;
  opponentScore: number;
  outcome: "W" | "L" | "D";
  /** True when the game was at a neutral site, so `home` is only the side
   *  the feed listed as home. */
  neutralSite?: boolean;
  /** Where a neutral-site game was played, when the feed names the place. */
  venue?: string;
  /** How the game ended when it went past regular time, in the feed's
   *  short words ("Final/OT", "Final/SO", "AET"). */
  finalDetail?: string;
  /** A tie settled by a penalty shootout: each side's shootout score. The
   *  outcome stays "D", as the game itself was drawn. Both or neither. */
  teamShootout?: number;
  opponentShootout?: number;
}

export interface GameFacts {
  league: string;
  providerEventId: string;
  venue: string | null;
  neutralSite: boolean;
  /** `recent`: most recent first, at most `RECENT_RESULTS` each.
   *  `record`: the side's stored results this season; null when none. */
  home: FactsSide;
  away: FactsSide;
  /** The two sides' stored meetings, most recent first, from the home
   *  side's point of view. */
  meetings: TeamResult[];
  /** The earliest stored result considered, ISO UTC; null when none. */
  resultsSince: string | null;
}

/** `standing`: the side's line in the league's stored table, set by the
 *  store when one applies to this game (lib/schedule/standings.ts). */
export interface FactsSide {
  recent: TeamResult[];
  record: TeamRecord | null;
  standing?: TeamStanding | null;
}

export const RECENT_RESULTS = 5;

/**
 * A side's wins, losses and draws over the stored games of the current
 * season, before the card's own game. It counts what is stored and says
 * from when (`since`, the earliest game counted): it is the full season
 * record only if every game since the season opened is stored, which
 * nothing here can prove, so the card never calls it one.
 */
export interface TeamRecord {
  wins: number;
  losses: number;
  draws: number;
  /** ISO 8601 UTC. */
  since: string;
}

/** A stored final, as the record needs it. */
export interface RecordGame {
  startsAt: number;
  homeTeamKey: string | null;
  awayTeamKey: string | null;
  homeScore: number | null;
  awayScore: number | null;
  seasonType: string | null;
}

/**
 * `teamKey`'s record over `finals` that started in `[fromMs, beforeMs)`.
 * Exhibition and postseason games are left out; a league that does not
 * label its games (domestic soccer) counts them all.
 */
export function buildRecord(
  teamKey: string | null,
  finals: readonly RecordGame[],
  fromMs: number | null,
  beforeMs: number,
): TeamRecord | null {
  if (teamKey === null) return null;
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let since: number | null = null;
  for (const f of finals) {
    if (f.startsAt >= beforeMs || (fromMs !== null && f.startsAt < fromMs)) continue;
    if (f.seasonType !== null && f.seasonType !== "regular") continue;
    if (f.homeScore === null || f.awayScore === null) continue;
    const home = f.homeTeamKey === teamKey;
    if (!home && f.awayTeamKey !== teamKey) continue;
    const diff = home ? f.homeScore - f.awayScore : f.awayScore - f.homeScore;
    if (diff > 0) wins += 1;
    else if (diff < 0) losses += 1;
    else draws += 1;
    if (since === null || f.startsAt < since) since = f.startsAt;
  }
  if (since === null) return null;
  return { wins, losses, draws, since: new Date(since).toISOString() };
}

export function resultFor(game: FactsGame, teamKey: string): TeamResult | null {
  if (game.homeScore === null || game.awayScore === null) return null;
  const home = game.homeTeamKey === teamKey;
  if (!home && game.awayTeamKey !== teamKey) return null;
  const teamScore = home ? game.homeScore : game.awayScore;
  const opponentScore = home ? game.awayScore : game.homeScore;
  const opponent = home
    ? (game.awayAbbreviation ?? game.awayTeam)
    : (game.homeAbbreviation ?? game.homeTeam);
  return {
    date: new Date(game.startsAt).toISOString(),
    opponent: sanitizeProviderString(opponent),
    home,
    teamScore,
    opponentScore,
    outcome: teamScore > opponentScore ? "W" : teamScore < opponentScore ? "L" : "D",
    ...(game.neutralSite === true ? { neutralSite: true } : {}),
    ...(game.neutralSite === true && game.venueName
      ? { venue: sanitizeProviderString(game.venueName).slice(0, 64) }
      : {}),
    ...(game.finalDetail
      ? { finalDetail: sanitizeProviderString(game.finalDetail).slice(0, 16) }
      : {}),
    ...(typeof game.homeShootout === "number" && typeof game.awayShootout === "number"
      ? {
          teamShootout: home ? game.homeShootout : game.awayShootout,
          opponentShootout: home ? game.awayShootout : game.homeShootout,
        }
      : {}),
  };
}

/**
 * The facts for `game`, from `finals`: finished games of the same league.
 * Only finals that started before `game` count, so a card never shows a
 * result from after its own game.
 */
export function buildGameFacts(
  league: string,
  game: FactsGame,
  finals: readonly FactsGame[],
  season: { finals: readonly RecordGame[]; startsAt: number | null } = {
    finals: [],
    startsAt: null,
  },
): GameFacts {
  const record = (teamKey: string | null): TeamRecord | null =>
    buildRecord(teamKey, season.finals, season.startsAt, game.startsAt);
  const earlier = finals
    .filter(
      (f) =>
        f.status === "final" &&
        f.startsAt < game.startsAt &&
        f.providerEventId !== game.providerEventId,
    )
    .sort((a, b) => b.startsAt - a.startsAt);
  const recent = (teamKey: string | null): TeamResult[] => {
    if (teamKey === null) return [];
    const out: TeamResult[] = [];
    for (const f of earlier) {
      const r = resultFor(f, teamKey);
      if (r) out.push(r);
      if (out.length === RECENT_RESULTS) break;
    }
    return out;
  };
  const homeKey = game.homeTeamKey;
  const awayKey = game.awayTeamKey;
  const meetings: TeamResult[] = [];
  if (homeKey !== null && awayKey !== null) {
    for (const f of earlier) {
      const same =
        (f.homeTeamKey === homeKey && f.awayTeamKey === awayKey) ||
        (f.homeTeamKey === awayKey && f.awayTeamKey === homeKey);
      const r = same ? resultFor(f, homeKey) : null;
      if (r) meetings.push(r);
      if (meetings.length === RECENT_RESULTS) break;
    }
  }
  const oldest = earlier.at(-1);
  return {
    league,
    providerEventId: game.providerEventId,
    venue: game.venueName ? sanitizeProviderString(game.venueName) : null,
    neutralSite: game.neutralSite === true,
    home: { recent: recent(homeKey), record: record(homeKey) },
    away: { recent: recent(awayKey), record: record(awayKey) },
    meetings,
    resultsSince: oldest ? new Date(oldest.startsAt).toISOString() : null,
  };
}
