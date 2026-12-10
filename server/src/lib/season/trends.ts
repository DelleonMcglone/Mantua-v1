/**
 * Task 115 — what a team's finished games show, quarter by quarter and
 * over the season: points per quarter (overtime apart), turnovers both
 * ways, the close-game record, the last four games against the ones
 * before, and results against teams with a winning record now. Each
 * figure says how many games it rests on. Pure.
 */
import { labelFor } from "./noise.ts";
import { record3, winRates, type Record3 } from "./records.ts";
import {
  CLOSE_GAME_POINTS,
  MIN_GAMES_TO_JUDGE,
  RECENT_GAMES,
  round1,
  viewsOf,
  type NoiseLabel,
  type SeasonGame,
  type TeamView,
} from "./types.ts";

export interface TeamTrends {
  teamKey: string;
  /** Regular season. */
  record: Record3;
  playoffRecord: Record3;
  quarters: {
    games: number;
    pointsFor: number[];
    pointsAgainst: number[];
    /** Games in which overtime points were scored (a scoreless overtime leaves no scoring play). */
    overtime: { games: number; pointsFor: number; pointsAgainst: number };
  };
  turnovers: {
    games: number;
    committedPerGame: number;
    forcedPerGame: number;
    marginPerGame: number;
  } | null;
  closeGames: Record3 & { games: number };
  recentForm: {
    games: number;
    avgMargin: number | null;
    earlierAvgMargin: number | null;
    label: NoiseLabel;
  };
  vsWinningTeams: Record3 & { games: number; avgMargin: number | null };
}

const mean = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;
const avg1 = (xs: readonly number[]): number | null => (xs.length ? round1(mean(xs)) : null);

function quarters(views: readonly TeamView[]): TeamTrends["quarters"] {
  const withPlays = views.filter((v) => v.game.periodPoints !== null);
  const side = (v: TeamView, own: boolean) => {
    const p = v.game.periodPoints ?? { home: [], away: [] };
    return own === v.home ? p.home : p.away;
  };
  const perQ = (own: boolean) =>
    [0, 1, 2, 3].map((q) =>
      withPlays.length ? round1(mean(withPlays.map((v) => side(v, own)[q] ?? 0))) : 0,
    );
  const ot = withPlays.filter((v) => side(v, true).length > 4);
  const otSum = (own: boolean) =>
    ot.reduce(
      (s, v) =>
        s +
        side(v, own)
          .slice(4)
          .reduce((a, b) => a + b, 0),
      0,
    );
  return {
    games: withPlays.length,
    pointsFor: perQ(true),
    pointsAgainst: perQ(false),
    overtime: { games: ot.length, pointsFor: otSum(true), pointsAgainst: otSum(false) },
  };
}

function recentForm(views: readonly TeamView[]): TeamTrends["recentForm"] {
  const recent = views.slice(-RECENT_GAMES).map((v) => v.margin);
  const earlier = views.slice(0, -RECENT_GAMES).map((v) => v.margin);
  const all = views.map((v) => v.margin);
  let interval = null;
  if (recent.length === RECENT_GAMES && earlier.length >= 2) {
    const m = mean(all);
    const sd = Math.sqrt(all.reduce((s, x) => s + (x - m) ** 2, 0) / (all.length - 1));
    const diff = mean(recent) - mean(earlier);
    const half = 1.96 * sd * Math.sqrt(1 / recent.length + 1 / earlier.length);
    interval = { value: diff, lo: diff - half, hi: diff + half };
  }
  return {
    games: recent.length,
    avgMargin: avg1(recent),
    earlierAvgMargin: avg1(earlier),
    label: labelFor(interval, 0, earlier.length, MIN_GAMES_TO_JUDGE, {
      above: "better lately",
      below: "worse lately",
    }),
  };
}

/**
 * @param teamKey canonical key, e.g. `nfl:KC`
 * @param games the season's games, playoffs included
 */
export function teamTrends(teamKey: string, games: readonly SeasonGame[]): TeamTrends {
  const views = viewsOf(teamKey, games);
  const withTo = views.filter((v) => v.game.turnovers !== null);
  const to = (v: TeamView, own: boolean) => {
    const t = v.game.turnovers ?? { home: 0, away: 0 };
    return own === v.home ? t.home : t.away;
  };
  const close = views.filter((v) => Math.abs(v.margin) <= CLOSE_GAME_POINTS);
  // An opponent's record without its games against this team, so beating
  // this team does not by itself make the opponent a winning one.
  const rates = winRates(games.filter((g) => g.homeKey !== teamKey && g.awayKey !== teamKey));
  const vsWinning = views.filter((v) => (rates.get(v.opponentKey) ?? 0) > 0.5);
  return {
    teamKey,
    record: record3(views.filter((v) => v.game.phase === "regular")),
    playoffRecord: record3(views.filter((v) => v.game.phase === "postseason")),
    quarters: quarters(views),
    turnovers: withTo.length
      ? {
          games: withTo.length,
          committedPerGame: round1(mean(withTo.map((v) => to(v, true)))),
          forcedPerGame: round1(mean(withTo.map((v) => to(v, false)))),
          marginPerGame: round1(mean(withTo.map((v) => to(v, false) - to(v, true)))),
        }
      : null,
    closeGames: { games: close.length, ...record3(close) },
    recentForm: recentForm(views),
    vsWinningTeams: {
      games: vsWinning.length,
      ...record3(vsWinning),
      avgMargin: avg1(vsWinning.map((v) => v.margin)),
    },
  };
}
