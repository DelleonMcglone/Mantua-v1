/**
 * Per-league Elo for the schedule leagues (owner, 2026-12-15): a forecast
 * model for every league that is not the NFL, run in SHADOW (D-163). It
 * records forecasts beside the market; nothing user-facing reads them,
 * and no league's number is shown until it passes the promotion rule
 * declared in docs/forecast/schedule-shadow-models.md.
 *
 * Standard Elo (lib/forecast/elo.ts's formulas, reused): the home side's
 * expected score E = 1 / (1 + 10^(−(Rh + H − Ra)/400)), each final moves
 * both ratings by K · (S − E) times the margin-of-victory multiplier.
 * Every rating used for a game is the one BEFORE it. A team's rating is
 * pulled toward the mean (kept share `carry`) when it returns from a gap
 * longer than OFFSEASON_GAP_DAYS, which is how a new season starts without
 * relying on season labels.
 *
 * Soccer has three results. Elo's E is P(home) + ½·P(draw); the draw share
 * is D · 4E(1−E) (largest between equal sides, D at E = ½), so
 * P(home) = E − ½P(draw) and P(away) = 1 − E − ½P(draw).
 *
 * The settings below were chosen BEFORE any result was looked at, from the
 * published sport-by-sport Elo practice (FiveThirtyEight's NBA, NHL, MLB,
 * college and club soccer ratings), and are part of the model version.
 * They are not fit to Mantua's data; changing one is a new version.
 *
 * A team with fewer than `minGames` finals on record gets no forecast:
 * no number is invented for a side the model has not seen. Pure.
 */
import type { ScheduleLeagueId } from "../../schedule/registry.ts";
import { eloExpectedHome, movMultiplier } from "../elo.ts";

export interface LeagueEloParams {
  k: number;
  /** Home advantage, rating points. */
  home: number;
  /** Share of the distance to the mean kept across an off-season. */
  carry: number;
  /** Finals a team needs on record before it gets a forecast. */
  minGames: number;
  /** Soccer: the draw share between equal sides. Absent: no draws. */
  drawRate?: number;
}

export const BASE_RATING = 1500;
export const OFFSEASON_GAP_DAYS = 60;

const BASKETBALL_COLLEGE: LeagueEloParams = { k: 25, home: 85, carry: 0.6, minGames: 8 };
const SOCCER: LeagueEloParams = { k: 20, home: 65, carry: 0.8, minGames: 8, drawRate: 0.26 };

/** Every schedule league's settings. The NFL is absent: it has its own models. */
export const LEAGUE_ELO_PARAMS: Readonly<
  Record<Exclude<ScheduleLeagueId, "nfl">, LeagueEloParams>
> = {
  nba: { k: 20, home: 100, carry: 0.75, minGames: 10 },
  wnba: { k: 20, home: 80, carry: 0.75, minGames: 8 },
  mlb: { k: 4, home: 24, carry: 0.67, minGames: 15 },
  nhl: { k: 6, home: 35, carry: 0.7, minGames: 10 },
  ncaaf: { k: 25, home: 55, carry: 0.6, minGames: 5 },
  ncaam: BASKETBALL_COLLEGE,
  ncaaw: BASKETBALL_COLLEGE,
  mls: SOCCER,
  epl: SOCCER,
  laliga: SOCCER,
  bundesliga: SOCCER,
  seriea: SOCCER,
  ligue1: SOCCER,
  ligamx: SOCCER,
  // Cup competitions mix clubs from many leagues that rarely meet; the
  // same settings, and the per-team minimum keeps thin sides out.
  ucl: SOCCER,
  uel: SOCCER,
};

export const SCHEDULE_ELO_MODEL = "elo-league-v1";

/** "elo-league-v1-nba-k20-h100-c0.75-m10": the settings are in the version. */
export function scheduleEloVersion(league: string, p: LeagueEloParams): string {
  const draw = p.drawRate === undefined ? "" : `-d${String(p.drawRate)}`;
  return `${SCHEDULE_ELO_MODEL}-${league}-k${String(p.k)}-h${String(p.home)}-c${String(p.carry)}-m${String(p.minGames)}${draw}`;
}

export interface EloFinal {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  /** Unix seconds. */
  startsAt: number;
  neutral: boolean;
}

export interface TeamRating {
  rating: number;
  games: number;
  /** Unix seconds of its last final. */
  lastAt: number;
}

export interface LeagueRatings {
  teams: Map<string, TeamRating>;
  finals: number;
  /** Unix seconds of the latest final used, or null. */
  latestAt: number | null;
}

/**
 * Fold one final into the ratings, in place. Callers apply finals in start
 * order; `rateLeague` does it for a whole list.
 */
export function applyFinal(ratings: LeagueRatings, g: EloFinal, p: LeagueEloParams): void {
  if (g.home === g.away) return;
  const gap = OFFSEASON_GAP_DAYS * 86_400;
  const current = (key: string): TeamRating => {
    const t = ratings.teams.get(key);
    if (!t) return { rating: BASE_RATING, games: 0, lastAt: g.startsAt };
    if (g.startsAt - t.lastAt > gap) {
      return { ...t, rating: BASE_RATING + (t.rating - BASE_RATING) * p.carry };
    }
    return t;
  };
  const h = current(g.home);
  const a = current(g.away);
  const homePts = g.neutral ? 0 : p.home;
  const e = eloExpectedHome(h.rating, a.rating, homePts);
  const s = g.homeScore > g.awayScore ? 1 : g.homeScore < g.awayScore ? 0 : 0.5;
  const margin = g.homeScore - g.awayScore;
  // A draw moves ratings by K · (½ − E) with no margin to multiply.
  const mult = margin === 0 ? 1 : movMultiplier(margin, h.rating + homePts - a.rating);
  const delta = p.k * mult * (s - e);
  ratings.teams.set(g.home, { rating: h.rating + delta, games: h.games + 1, lastAt: g.startsAt });
  ratings.teams.set(g.away, { rating: a.rating - delta, games: a.games + 1, lastAt: g.startsAt });
  ratings.finals += 1;
  ratings.latestAt = g.startsAt;
}

/** Ratings after every final, in start order. */
export function rateLeague(finals: readonly EloFinal[], p: LeagueEloParams): LeagueRatings {
  const ratings: LeagueRatings = { teams: new Map(), finals: 0, latestAt: null };
  for (const g of [...finals].sort((a, b) => a.startsAt - b.startsAt)) applyFinal(ratings, g, p);
  return ratings;
}

export interface LeagueForecast {
  homeBps: number;
  awayBps: number;
  /** Soccer only. */
  drawBps?: number;
  homeRating: number;
  awayRating: number;
}

/**
 * The forecast for one game, or null when either side has too few finals
 * on record. `at` (Unix seconds) applies the off-season pull to a side
 * coming back from a long gap, as its next final would.
 */
export function forecastGame(
  ratings: LeagueRatings,
  home: string,
  away: string,
  neutral: boolean,
  at: number,
  p: LeagueEloParams,
): LeagueForecast | null {
  const side = (key: string): number | null => {
    const t = ratings.teams.get(key);
    if (!t || t.games < p.minGames) return null;
    return at - t.lastAt > OFFSEASON_GAP_DAYS * 86_400
      ? BASE_RATING + (t.rating - BASE_RATING) * p.carry
      : t.rating;
  };
  const rh = side(home);
  const ra = side(away);
  if (rh === null || ra === null) return null;
  const e = eloExpectedHome(rh, ra, neutral ? 0 : p.home);
  if (p.drawRate === undefined) {
    const homeBps = Math.round(e * 10_000);
    return { homeBps, awayBps: 10_000 - homeBps, homeRating: rh, awayRating: ra };
  }
  const draw = p.drawRate * 4 * e * (1 - e);
  const homeBps = Math.round((e - draw / 2) * 10_000);
  const drawBps = Math.round(draw * 10_000);
  return {
    homeBps,
    drawBps,
    awayBps: 10_000 - homeBps - drawBps,
    homeRating: rh,
    awayRating: ra,
  };
}
