/**
 * Where the heavy-favourite shortfall comes from (owner, 2026-11-30: "fix
 * the model so it stops rating heavy favorites too low").
 *
 * A diagnostic, not a model and not a verdict. On every game with a
 * closing moneyline in nflverse's games.csv it scores four forecasters in
 * two bands: the games the SPORTSBOOK made an 80%+ favourite (the band
 * the restore rule D-179 judges) and the games each forecaster ITSELF made
 * an 80%+ favourite. A forecaster that is honest but knows less than the
 * sportsbook is unbiased in its own band and too low in the sportsbook's,
 * because that band is chosen with information the forecaster lacks.
 *
 * The forecasters use fixed, untuned settings and never see the price of
 * the game they forecast:
 *   - results: an Elo rating on final scores (K 20, home 48, carry 0.5, margin multiplier);
 *   - past lines: a rating learned from each team's EARLIER closing spreads;
 *   - results stretched: the results forecast pushed away from 50% on the log-odds scale.
 * Pure: the caller supplies the rows.
 */

import { teamCode } from "../adjust/teams.ts";
import { bootstrapMeanCi, type MeanCi } from "../calibration/bootstrap.ts";

export interface SourceGame {
  season: number;
  /** yyyy-mm-dd */
  day: string;
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  neutral: boolean;
  /** Vig-removed closing home-win probability, null when the file has no moneyline. */
  marketHome: number | null;
  /** Closing spread, positive when the home team is favoured; null when missing. */
  spread: number | null;
}

const number = (v: string | undefined): number | null => {
  if (v === undefined || v === "" || v === "NA") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** American odds to the implied probability, vig included. */
export const impliedFromAmerican = (odds: number): number =>
  odds < 0 ? -odds / (-odds + 100) : 100 / (odds + 100);

/**
 * @param rows nflverse games.csv as records
 * @param through the last season to keep
 * @returns finished games in date order
 */
export function parseSourceGames(
  rows: readonly Record<string, string>[],
  through: number,
): SourceGame[] {
  const out: SourceGame[] = [];
  for (const r of rows) {
    const season = number(r["season"]);
    const hs = number(r["home_score"]);
    const as = number(r["away_score"]);
    const day = r["gameday"];
    const home = r["home_team"];
    const away = r["away_team"];
    if (season === null || season > through || hs === null || as === null) continue;
    if (!day || !home || !away) continue;
    const hm = number(r["home_moneyline"]);
    const am = number(r["away_moneyline"]);
    const ph = hm === null || hm === 0 ? null : impliedFromAmerican(hm);
    const pa = am === null || am === 0 ? null : impliedFromAmerican(am);
    out.push({
      season,
      day,
      home: teamCode(home),
      away: teamCode(away),
      homeScore: hs,
      awayScore: as,
      neutral: r["location"] === "Neutral",
      marketHome: ph === null || pa === null ? null : ph / (ph + pa),
      spread: number(r["spread_line"]),
    });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

export const ELO = { k: 20, home: 48, carry: 0.5 } as const;
export const PAST_LINES = { alpha: 0.25, homePoints: 2, carry: 0.75, sd: 13.5 } as const;
export const STRETCHES = [1.2, 1.4] as const;

/**
 * Elo on final scores with the usual margin multiplier.
 *
 * @returns the home-win probability for each game, formed before it is played
 */
export function resultsForecasts(games: readonly SourceGame[]): number[] {
  const rating = new Map<string, number>();
  let season: number | null = null;
  return games.map((g) => {
    if (g.season !== season) {
      season = g.season;
      for (const [t, r] of rating) rating.set(t, 1500 + (r - 1500) * ELO.carry);
    }
    const rh = rating.get(g.home) ?? 1500;
    const ra = rating.get(g.away) ?? 1500;
    const diff = rh - ra + (g.neutral ? 0 : ELO.home);
    const p = 1 / (1 + 10 ** (-diff / 400));
    const y = g.homeScore === g.awayScore ? 0.5 : g.homeScore > g.awayScore ? 1 : 0;
    const margin = Math.abs(g.homeScore - g.awayScore);
    const winnerDiff = y >= 0.5 ? diff : -diff;
    const mult = margin > 0 ? (Math.log(margin + 1) * 2.2) / (winnerDiff * 0.001 + 2.2) : 1;
    rating.set(g.home, rh + ELO.k * mult * (y - p));
    rating.set(g.away, ra - ELO.k * mult * (y - p));
    return p;
  });
}

const normalCdf = (z: number): number => {
  // Abramowitz and Stegun 7.1.26, accurate to about 1e-7.
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
};

/**
 * A team rating in points, learned only from closing spreads of games
 * already played. The game being forecast contributes its spread after
 * its forecast is formed.
 *
 * @returns the home-win probability for each game
 */
export function pastLineForecasts(games: readonly SourceGame[]): number[] {
  const rating = new Map<string, number>();
  let season: number | null = null;
  return games.map((g) => {
    if (g.season !== season) {
      season = g.season;
      for (const [t, r] of rating) rating.set(t, r * PAST_LINES.carry);
    }
    const rh = rating.get(g.home) ?? 0;
    const ra = rating.get(g.away) ?? 0;
    const expected = rh - ra + (g.neutral ? 0 : PAST_LINES.homePoints);
    if (g.spread !== null) {
      const err = g.spread - expected;
      rating.set(g.home, rh + PAST_LINES.alpha * err);
      rating.set(g.away, ra - PAST_LINES.alpha * err);
    }
    return normalCdf(expected / PAST_LINES.sd);
  });
}

/** A probability pushed away from 50% by a factor on the log-odds scale. */
export function stretch(p: number, factor: number): number {
  const q = Math.min(Math.max(p, 1e-9), 1 - 1e-9);
  return 1 / (1 + Math.exp(-factor * Math.log(q / (1 - q))));
}

export interface Scored {
  game: SourceGame;
  forecast: number;
}

/**
 * Forecast minus outcome for the favourite, on the games `select` puts at
 * 80% or more for either side. Ties are left out.
 */
export function bandErrors(
  rows: readonly Scored[],
  select: (r: Scored) => number | null,
  threshold = 0.8,
): number[] {
  const out: number[] = [];
  for (const r of rows) {
    if (r.game.homeScore === r.game.awayScore) continue;
    const y = r.game.homeScore > r.game.awayScore ? 1 : 0;
    const s = select(r);
    if (s === null) continue;
    if (s >= threshold) out.push(r.forecast - y);
    else if (s <= 1 - threshold) out.push(1 - r.forecast - (1 - y));
  }
  return out;
}

export function logLoss(rows: readonly Scored[]): number | null {
  let sum = 0;
  let n = 0;
  for (const r of rows) {
    if (r.game.homeScore === r.game.awayScore) continue;
    const y = r.game.homeScore > r.game.awayScore ? 1 : 0;
    const p = Math.min(Math.max(r.forecast, 1e-6), 1 - 1e-6);
    sum -= y * Math.log(p) + (1 - y) * Math.log(1 - p);
    n += 1;
  }
  return n === 0 ? null : sum / n;
}

export interface SourceRow {
  forecaster: string;
  logLoss: number | null;
  /** In the sportsbook's 80%+ band. */
  marketBand: { n: number; bias: MeanCi | null };
  /** In the forecaster's own 80%+ band. */
  ownBand: { n: number; bias: MeanCi | null };
}

export interface FavouriteSourceReport {
  fromSeason: number;
  throughSeason: number;
  games: number;
  rows: SourceRow[];
}

/**
 * @param games every finished game, in date order (earlier seasons warm the ratings up)
 * @param fromSeason the first season scored
 * @param opts the bootstrap's seed and resamples
 */
export function favouriteSource(
  games: readonly SourceGame[],
  fromSeason: number,
  opts: { seed: number; resamples: number },
): FavouriteSourceReport {
  const results = resultsForecasts(games);
  const past = pastLineForecasts(games);
  const scoredIndex = games
    .map((g, i) => ({ g, i }))
    .filter(({ g }) => g.marketHome !== null && g.season >= fromSeason);
  const pick = (f: (g: SourceGame, i: number) => number): Scored[] =>
    scoredIndex.map(({ g, i }) => ({ game: g, forecast: f(g, i) }));
  const at = (xs: readonly number[], i: number): number => xs[i] ?? 0.5;
  const named: [string, Scored[]][] = [
    ["sportsbook closing line", pick((g) => g.marketHome ?? 0.5)],
    ["results rating (Elo)", pick((_, i) => at(results, i))],
    ["rating from past closing lines", pick((_, i) => at(past, i))],
    ...STRETCHES.map((k): [string, Scored[]] => [
      `results rating stretched x${String(k)}`,
      pick((_, i) => stretch(at(results, i), k)),
    ]),
  ];
  const row = (forecaster: string, rows: Scored[]): SourceRow => {
    const inMarket = bandErrors(rows, (r) => r.game.marketHome);
    const inOwn = bandErrors(rows, (r) => r.forecast);
    return {
      forecaster,
      logLoss: logLoss(rows),
      marketBand: { n: inMarket.length, bias: bootstrapMeanCi(inMarket, opts) },
      ownBand: { n: inOwn.length, bias: bootstrapMeanCi(inOwn, opts) },
    };
  };
  return {
    fromSeason,
    throughSeason: games.reduce((m, g) => Math.max(m, g.season), fromSeason),
    games: scoredIndex.length,
    rows: named.map(([n, r]) => row(n, r)),
  };
}

const signed = (v: number): string => `${v >= 0 ? "+" : ""}${v.toFixed(3)}`;
const ci = (m: MeanCi | null): string =>
  m ? `${signed(m.mean)} [${signed(m.lo)}, ${signed(m.hi)}]` : "no data";

/** The report as plain lines for the terminal. */
export function renderFavouriteSource(r: FavouriteSourceReport): string {
  const lines = [
    `Heavy favourites, seasons ${String(r.fromSeason)} to ${String(r.throughSeason)}: ${String(r.games)} games with a closing moneyline.`,
    "Bias is forecast minus outcome for the favourite; negative means rated too low.",
    "",
  ];
  for (const x of r.rows) {
    lines.push(
      `${x.forecaster} (log loss ${x.logLoss === null ? "n/a" : x.logLoss.toFixed(4)})`,
      `  on the sportsbook's 80%+ favourites (${String(x.marketBand.n)} games): ${ci(x.marketBand.bias)}`,
      `  on its own 80%+ favourites (${String(x.ownBand.n)} games): ${ci(x.ownBand.bias)}`,
    );
  }
  return lines.join("\n");
}
