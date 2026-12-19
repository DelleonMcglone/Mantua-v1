/**
 * From stored schedule rows (`canonical_games`) to the playoff
 * simulation's input: the 32 teams with their conference and division,
 * the finished regular-season games, the ones still to play, and a
 * home-win probability for any matchup.
 *
 * Two probability models, neither an approved signal (D-163):
 *   - "elo":  the Task 083 Elo (forecast/elo.ts, default settings) run
 *             over the season's finished games, seeded from the previous
 *             season's ratings regressed toward the mean when those rows
 *             are given. Ratings are held fixed through the simulation.
 *   - "even": every game a coin flip. A baseline that uses only the
 *             standings and the schedule.
 *
 * Pure: the caller reads the rows.
 */
import { DEFAULT_ELO, eloExpectedHome, regressToMean, runElo } from "../forecast/elo.ts";
import type { GameRow } from "../forecast/reconstruct.ts";
import { NFL_DIVISIONS, conferenceOf } from "./nfl-divisions.ts";
import type { TiebreakGame, TiebreakTeam } from "./nfl-tiebreak.ts";
import type { RemainingGame, WinProbability } from "./playoff-sim.ts";

export interface ScheduleRow {
  gameId: string;
  season: number;
  week: number;
  seasonType: string;
  homeTeamKey: string;
  awayTeamKey: string;
  kickoffMs: number;
  neutral: boolean;
  homeScore: number | null;
  awayScore: number | null;
}

export type SimModel = "elo" | "even";

export const NFL_TEAMS: readonly TiebreakTeam[] = Object.entries(NFL_DIVISIONS).flatMap(
  ([division, keys]) =>
    keys.map((id) => ({ id, conference: conferenceOf(id) ?? division.slice(0, 3), division })),
);

const isFinal = (r: ScheduleRow): r is ScheduleRow & { homeScore: number; awayScore: number } =>
  r.homeScore !== null && r.awayScore !== null;

export interface SeasonSplit {
  played: TiebreakGame[];
  remaining: RemainingGame[];
  /** Weeks with at least one finished game, and the last of them. */
  lastPlayedWeek: number | null;
}

/**
 * Split one season's regular-season rows into finished and still to play.
 * @param throughWeek treat every game after this week as not yet played
 *   (for looking back at an earlier point of a finished season)
 */
export function splitSeason(rows: readonly ScheduleRow[], throughWeek?: number): SeasonSplit {
  const known = new Set(NFL_TEAMS.map((t) => t.id));
  const played: TiebreakGame[] = [];
  const remaining: RemainingGame[] = [];
  let last: number | null = null;
  for (const r of rows) {
    if (r.seasonType !== "REG") continue;
    if (!known.has(r.homeTeamKey) || !known.has(r.awayTeamKey)) {
      throw new Error(`${r.gameId}: unknown team ${r.homeTeamKey} or ${r.awayTeamKey}`);
    }
    if (isFinal(r) && (throughWeek === undefined || r.week <= throughWeek)) {
      played.push({
        home: r.homeTeamKey,
        away: r.awayTeamKey,
        homeScore: r.homeScore,
        awayScore: r.awayScore,
      });
      last = Math.max(last ?? 0, r.week);
    } else {
      remaining.push({ home: r.homeTeamKey, away: r.awayTeamKey, neutral: r.neutral });
    }
  }
  return { played, remaining, lastPlayedWeek: last };
}

const toGameRow = (r: ScheduleRow & { homeScore: number; awayScore: number }): GameRow => ({
  id: r.gameId,
  startsAt: r.kickoffMs,
  home: r.homeTeamKey,
  away: r.awayTeamKey,
  homeScore: r.homeScore,
  awayScore: r.awayScore,
  final: true,
  week: r.week,
  neutral: r.neutral,
});

/**
 * Elo ratings after the season's finished games (regular season only,
 * through `throughWeek` when given), seeded from the previous season's
 * finished games, playoffs included, when those rows are supplied.
 */
export function eloRatings(
  season: readonly ScheduleRow[],
  previous: readonly ScheduleRow[] = [],
  throughWeek?: number,
): Map<string, number> {
  const prior = previous.filter(isFinal).filter((r) => r.seasonType !== "PRE");
  const seed = prior.length
    ? regressToMean(runElo(prior.map(toGameRow)).ratings)
    : new Map<string, number>();
  const finals = season
    .filter(isFinal)
    .filter((r) => r.seasonType === "REG" && (throughWeek === undefined || r.week <= throughWeek));
  const { ratings } = runElo(finals.map(toGameRow), seed);
  // a team with no finished game this season keeps its seed
  return new Map(
    NFL_TEAMS.map((t) => [t.id, ratings.get(t.id) ?? seed.get(t.id) ?? DEFAULT_ELO.base]),
  );
}

export function winProbability(
  model: SimModel,
  ratings?: ReadonlyMap<string, number>,
): WinProbability {
  if (model === "even") return () => 0.5;
  if (!ratings) throw new Error("the elo model needs ratings");
  return (home, away, neutral) =>
    eloExpectedHome(
      ratings.get(home) ?? DEFAULT_ELO.base,
      ratings.get(away) ?? DEFAULT_ELO.base,
      neutral ? 0 : DEFAULT_ELO.home,
    );
}
