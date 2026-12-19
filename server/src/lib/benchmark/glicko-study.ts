/**
 * EXP-037 — Glicko-2 vs the schedule-league Elo on stored team history
 * (docs/experiments/exp-037-glicko-preregistration.md).
 *
 * Per league, finals in start order, one UTC day at a time: every game of
 * day d is forecast by both models from finals of earlier days only, then
 * day d's finals are folded in (Elo game by game, Glicko-2 as one period).
 * Games in the scored window with both forecasts are scored on multi-class
 * Brier; the family is one test per league with at least 300 scored games
 * plus a pooled early-season test, day-clustered bootstrap, Holm, and the
 * pre-registered practical threshold.
 *
 * Research only; nothing in production imports this file. Pure.
 */
import { seededRandom } from "../calibration/random.ts";
import { holm } from "../evidence/fwer.ts";
import {
  applyFinal,
  forecastGame,
  type EloFinal,
  type LeagueEloParams,
  type LeagueRatings,
} from "../forecast/schedule-elo/model.ts";
import {
  brier,
  homeEce,
  resultOf,
  type Probs,
  type Result,
} from "../forecast/schedule-elo/report.ts";
import { logisticFit } from "../forecast/schedule-elo/rule-v2.ts";
import {
  applyDay,
  dayOf,
  forecastGlicko,
  teamAt,
  type GlickoParams,
  type GlickoTeam,
} from "../forecast/glicko/glicko2.ts";

export const GLICKO_STUDY_SEED = 20261219;
export const GLICKO_STUDY_RESAMPLES = 2000;
/** Unix seconds: 2016-08-01T00:00:00Z and 2026-08-01T00:00:00Z. */
export const WINDOW_FROM = Date.UTC(2016, 7, 1) / 1000;
export const WINDOW_TO = Date.UTC(2026, 7, 1) / 1000;
export const MIN_SCORED_GAMES = 300;
export const EARLY_SEASON_GAMES = 10;
export const PRACTICAL_BRIER = 0.0005;
export const ALPHA = 0.05;

export interface StudyScoredGame {
  league: string;
  gameId: string;
  /** Cluster key: league + UTC day. */
  cluster: string;
  result: Result;
  elo: Probs;
  glicko: Probs;
  early: boolean;
  /** Mean of both sides' Glicko RD at forecast time, rating points. */
  meanRd: number;
}

export interface LeagueRun {
  league: string;
  finals: number;
  inWindow: number;
  scored: StudyScoredGame[];
  /** Two-way games in the window with equal scores (not scored). */
  ties: number;
  /** Window games where either model had no forecast (too few finals). */
  noForecast: number;
}

const probs = (f: { homeBps: number; awayBps: number; drawBps?: number }): Probs => ({
  home: f.homeBps / 10_000,
  away: f.awayBps / 10_000,
  ...(f.drawBps !== undefined ? { draw: f.drawBps / 10_000 } : {}),
});

/** Run both models over one league's finals. */
export function runLeague(
  league: string,
  finals: readonly (EloFinal & { gameId: string })[],
  elo: LeagueEloParams,
  window: { from: number; to: number } = { from: WINDOW_FROM, to: WINDOW_TO },
): LeagueRun {
  const glickoParams: GlickoParams = {
    home: elo.home,
    carry: elo.carry,
    minGames: elo.minGames,
    ...(elo.drawRate !== undefined ? { drawRate: elo.drawRate } : {}),
  };
  const sorted = [...finals].sort((a, b) => a.startsAt - b.startsAt);
  const ratings: LeagueRatings = { teams: new Map(), finals: 0, latestAt: null };
  const teams = new Map<string, GlickoTeam>();
  const out: LeagueRun = {
    league,
    finals: sorted.length,
    inWindow: 0,
    scored: [],
    ties: 0,
    noForecast: 0,
  };
  const twoWay = elo.drawRate === undefined;
  for (let i = 0; i < sorted.length; ) {
    const day = dayOf(sorted[i].startsAt);
    let j = i;
    while (j < sorted.length && dayOf(sorted[j].startsAt) === day) j += 1;
    const games = sorted.slice(i, j);
    // 1. forecasts from finals of earlier days only
    for (const g of games) {
      if (g.startsAt < window.from || g.startsAt >= window.to) continue;
      out.inWindow += 1;
      if (twoWay && g.homeScore === g.awayScore) {
        out.ties += 1;
        continue;
      }
      const e = forecastGame(ratings, g.home, g.away, g.neutral, g.startsAt, elo);
      const gl = forecastGlicko(teams, g, glickoParams);
      if (e === null || gl === null) {
        out.noForecast += 1;
        continue;
      }
      const h = teamAt(teams.get(g.home), day, g.startsAt, glickoParams);
      const a = teamAt(teams.get(g.away), day, g.startsAt, glickoParams);
      out.scored.push({
        league,
        gameId: g.gameId,
        cluster: `${league}:${String(day)}`,
        result: resultOf(g.homeScore, g.awayScore),
        elo: probs(e),
        glicko: probs(gl),
        early: h.seasonGames <= EARLY_SEASON_GAMES || a.seasonGames <= EARLY_SEASON_GAMES,
        meanRd: (gl.homeRd + gl.awayRd) / 2,
      });
    }
    // 2. then fold the day's finals in
    for (const g of games) applyFinal(ratings, g, elo);
    applyDay(teams, games, glickoParams);
    i = j;
  }
  return out;
}

export interface ClusteredDiff {
  n: number;
  clusters: number;
  mean: number;
  lo: number;
  hi: number;
  /** Two-sided, +1 corrected, capped at 1. */
  p: number;
}

/** Mean of xs with a cluster-resampled 95% interval and two-sided p for mean = 0. */
export function clusteredDiff(
  xs: readonly number[],
  clusterOf: readonly string[],
  resamples = GLICKO_STUDY_RESAMPLES,
  seed = GLICKO_STUDY_SEED,
): ClusteredDiff | null {
  if (xs.length === 0 || xs.length !== clusterOf.length) return null;
  const byKey = new Map<string, number[]>();
  clusterOf.forEach((k, i) => {
    const list = byKey.get(k);
    if (list) list.push(i);
    else byKey.set(k, [i]);
  });
  const groups = [...byKey.values()];
  const c = groups.length;
  const rnd = seededRandom(seed);
  const means: number[] = [];
  for (let r = 0; r < resamples; r += 1) {
    let s = 0;
    let n = 0;
    for (let k = 0; k < c; k += 1) {
      for (const i of groups[Math.floor(rnd() * c)]) {
        s += xs[i];
        n += 1;
      }
    }
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  const pick = (q: number) =>
    means[Math.min(resamples - 1, Math.max(0, Math.floor(q * resamples)))];
  const ge = means.filter((m) => m >= 0).length;
  const le = means.filter((m) => m <= 0).length;
  return {
    n: xs.length,
    clusters: c,
    mean: xs.reduce((s, x) => s + x, 0) / xs.length,
    lo: pick(0.025),
    hi: pick(0.975),
    p: Math.min(1, (2 * (Math.min(ge, le) + 1)) / (resamples + 1)),
  };
}

export type Verdict = "glicko better" | "glicko worse" | "no practical difference" | "inconclusive";

export interface FamilyTest {
  id: string;
  games: number;
  diff: ClusteredDiff | null;
  pHolm: number | null;
  verdict: Verdict;
}

const diffs = (games: readonly StudyScoredGame[]) =>
  games.map((g) => brier(g.glicko, g.result) - brier(g.elo, g.result));

/** The pre-registered family: H-<league> for leagues with ≥ 300 scored games, then H-early. */
export function testFamily(runs: readonly LeagueRun[]): {
  tests: FamilyTest[];
  untested: { league: string; games: number }[];
} {
  const inFamily = runs.filter((r) => r.scored.length >= MIN_SCORED_GAMES);
  const raw = inFamily.map((r) => ({
    id: `H-${r.league}`,
    games: r.scored.length,
    diff: clusteredDiff(
      diffs(r.scored),
      r.scored.map((g) => g.cluster),
    ),
  }));
  const early = inFamily.flatMap((r) => r.scored.filter((g) => g.early));
  raw.push({
    id: "H-early",
    games: early.length,
    diff: clusteredDiff(
      diffs(early),
      early.map((g) => g.cluster),
    ),
  });
  const adj = holm(raw.map((t) => t.diff?.p ?? 1));
  const tests = raw.map((t, i): FamilyTest => {
    const pHolm = t.diff ? adj[i] : null;
    let verdict: Verdict = "inconclusive";
    if (t.diff && pHolm !== null && pHolm <= ALPHA) {
      if (t.diff.mean <= -PRACTICAL_BRIER) verdict = "glicko better";
      else if (t.diff.mean >= PRACTICAL_BRIER) verdict = "glicko worse";
      else verdict = "no practical difference";
    }
    return { ...t, pHolm, verdict };
  });
  return {
    tests,
    untested: runs
      .filter((r) => r.scored.length < MIN_SCORED_GAMES)
      .map((r) => ({ league: r.league, games: r.scored.length })),
  };
}

const logLoss = (p: Probs, r: Result): number => {
  const q = r === 0 ? p.home : r === 1 ? p.away : (p.draw ?? 0);
  return -Math.log(Math.min(1 - 1e-6, Math.max(1e-6, q)));
};
const logit = (p: number) => {
  const q = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return Math.log(q / (1 - q));
};

export interface ModelSummary {
  model: "elo" | "glicko";
  brier: number;
  logLoss: number;
  intercept: number | null;
  slope: number | null;
  ece: number | null;
}

/** Descriptive scores for one set of games (not tested). */
export function describe(games: readonly StudyScoredGame[]): {
  games: number;
  early: number;
  meanRd: number | null;
  models: ModelSummary[];
} {
  const n = games.length;
  const models = (["elo", "glicko"] as const).map((model): ModelSummary => {
    const ps = games.map((g) => g[model]);
    const won = games.map((g) => (g.result === 0 ? 1 : 0));
    const fit =
      n > 0
        ? logisticFit(
            ps.map((p) => logit(p.home)),
            won,
          )
        : null;
    return {
      model,
      brier: n ? games.reduce((s, g) => s + brier(g[model], g.result), 0) / n : Number.NaN,
      logLoss: n ? games.reduce((s, g) => s + logLoss(g[model], g.result), 0) / n : Number.NaN,
      intercept: fit?.intercept ?? null,
      slope: fit?.slope ?? null,
      ece: homeEce(games.map((g) => ({ p: g[model].home, won: g.result === 0 }))),
    };
  });
  return {
    games: n,
    early: games.filter((g) => g.early).length,
    meanRd: n ? games.reduce((s, g) => s + g.meanRd, 0) / n : null,
    models,
  };
}
