/**
 * Task 115 — the shapes every season analysis shares.
 *
 * A `SeasonGame` is one finished NFL game, twins merged, built only from
 * stored rows (season-games.ts). Every figure an analysis returns carries
 * the number of games behind it and a noise label (noise.ts), so a 17-game
 * sample never reads as a prediction.
 */

/** Where a game sits in the season. Preseason games never become SeasonGames. */
export type SeasonPhase = "regular" | "postseason";

/** Points scored in each period, by side. Index 0 is the first quarter; index 4+ is overtime. */
export interface PeriodPoints {
  home: number[];
  away: number[];
}

export interface SeasonGame {
  providerEventId: string;
  startsAt: Date;
  phase: SeasonPhase;
  homeKey: string;
  awayKey: string;
  homeName: string;
  awayName: string;
  homeScore: number;
  awayScore: number;
  /** Home win probability of the last sportsbook line before kickoff, bps; null when none. */
  closingHomeBps: number | null;
  /** Home team's spread on the last line before kickoff that carried one (−3 = home gives 3). */
  closingHomeSpread: number | null;
  /** Points per period from the stored scoring plays; null when no plays are stored. */
  periodPoints: PeriodPoints | null;
  /** Turnovers each side committed, from the box score; null when not stored. */
  turnovers: { home: number; away: number } | null;
}

/** How a figure stands against chance. */
export type NoiseLabel =
  | "too few to judge"
  | "within the noise"
  | "above the market"
  | "below the market"
  | "covered more often"
  | "covered less often"
  | "agent better"
  | "agent worse"
  | "better lately"
  | "worse lately";

/** An estimate with its 95% interval. */
export interface Interval {
  value: number;
  lo: number;
  hi: number;
}

/** Fewest games behind any season verdict. */
export const MIN_GAMES_TO_JUDGE = 6;
/** Fewest scored forecasts behind a per-team track-record verdict. */
export const MIN_TRACK_GAMES = 10;
/** A game decided by this many points or fewer is a close game. */
export const CLOSE_GAME_POINTS = 8;
/** The window of the recent-form comparison. */
export const RECENT_GAMES = 4;

/** One team's side of a game. */
export interface TeamView {
  game: SeasonGame;
  home: boolean;
  opponentKey: string;
  teamScore: number;
  opponentScore: number;
  /** Team score minus opponent score. */
  margin: number;
}

/**
 * The team's side of every game it played, oldest first.
 * @param teamKey canonical key, e.g. `nfl:KC`
 * @param games the season's games, any order
 */
export function viewsOf(teamKey: string, games: readonly SeasonGame[]): TeamView[] {
  return games
    .filter((g) => g.homeKey === teamKey || g.awayKey === teamKey)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .map((game) => {
      const home = game.homeKey === teamKey;
      const teamScore = home ? game.homeScore : game.awayScore;
      const opponentScore = home ? game.awayScore : game.homeScore;
      return {
        game,
        home,
        opponentKey: home ? game.awayKey : game.homeKey,
        teamScore,
        opponentScore,
        margin: teamScore - opponentScore,
      };
    });
}

/** 1 for a win, ½ for a tie, 0 for a loss. */
export const resultOf = (v: TeamView): number => (v.margin > 0 ? 1 : v.margin === 0 ? 0.5 : 0);

/** Rounded to one decimal place. */
export const round1 = (x: number): number => Math.round(x * 10) / 10;
/** Rounded to three decimal places. */
export const round3 = (x: number): number => Math.round(x * 1000) / 1000;
