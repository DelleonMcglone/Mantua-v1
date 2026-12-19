/**
 * EXP-040 — accuracy of the simulated NFL playoff odds
 * (docs/experiments/exp-040-playoff-odds-preregistration.md).
 *
 * `buildForecasts` runs the playoff simulation at each checkpoint of each
 * scored season for both models (Elo and coin flip, same seed) and pairs
 * every team's probabilities with what happened. `analyse` applies the
 * pre-registered test (Brier difference, cluster bootstrap over
 * season-conferences, threshold and four-of-five-seasons condition), the
 * calibration description with its declared criteria, and the descriptive
 * tables.
 *
 * Research only; nothing in production imports this file. Pure.
 */
import { seededRandom } from "../calibration/random.ts";
import { nflStandings } from "./nfl-tiebreak.ts";
import {
  eloRatings,
  NFL_TEAMS,
  splitSeason,
  winProbability,
  type ScheduleRow,
} from "./playoff-sim-input.ts";
import { PLAYOFF_SEEDS, simulatePlayoffs } from "./playoff-sim.ts";

export const STUDY_SEED = 20261220;
export const STUDY_SIMS = 20_000;
export const STUDY_RESAMPLES = 10_000;
export const SCORED_SEASONS: readonly number[] = [2021, 2022, 2023, 2024, 2025];
export const CHECKPOINT_WEEKS: readonly number[] = [3, 6, 9, 12, 15];
export const PRACTICAL_BRIER = 0.005;
export const ALPHA = 0.05;
export const MIN_SEASONS_SAME_SIGN = 4;
export const MAX_CALIBRATION_ERROR = 0.05;
/** Forecast bands for the reliability table: upper edges. */
export const BANDS: readonly number[] = [0.05, 0.25, 0.75, 0.95, 1];
/** Forecasts are clipped to [0.5%, 99.5%] before log loss and log-odds. */
export const CLIP = 0.005;
/** More failed bootstrap fits than this share and the slope is reported as not determinable. */
export const MAX_FAILED_FIT_SHARE = 0.01;
/** The share of teams that qualify. */
export const BASE_RATE = PLAYOFF_SEEDS / 16;

export type Target = "playoffs" | "division" | "topSeed";
export const TARGETS: readonly Target[] = ["playoffs", "division", "topSeed"];
export type Model = "elo" | "even";

export interface Forecast {
  season: number;
  week: number;
  team: string;
  conference: string;
  /** Cluster key: one season's conference. */
  cluster: string;
  elo: Record<Target, number>;
  even: Record<Target, number>;
  outcome: Record<Target, 0 | 1>;
}

export interface BuildResult {
  forecasts: Forecast[];
  runs: {
    season: number;
    week: number;
    played: number;
    remaining: number;
    scoreDependentShare: Record<Model, number>;
  }[];
}

export interface BuildConfig {
  seasons?: readonly number[];
  weeks?: readonly number[];
  sims?: number;
  seed?: number;
}

/**
 * @param bySeason each season's regular-season rows; a scored season's
 *   previous season, when present, seeds its Elo ratings
 */
export function buildForecasts(
  bySeason: ReadonlyMap<number, readonly ScheduleRow[]>,
  cfg: BuildConfig = {},
): BuildResult {
  const seasons = cfg.seasons ?? SCORED_SEASONS;
  const weeks = cfg.weeks ?? CHECKPOINT_WEEKS;
  const sims = cfg.sims ?? STUDY_SIMS;
  const baseSeed = cfg.seed ?? STUDY_SEED;
  const out: BuildResult = { forecasts: [], runs: [] };
  for (const season of seasons) {
    const rows = bySeason.get(season);
    if (!rows) throw new Error(`no games for season ${String(season)}`);
    const previous = bySeason.get(season - 1) ?? [];
    const full = splitSeason(rows);
    if (full.remaining.length > 0) throw new Error(`season ${String(season)} is not finished`);
    const final = new Map(nflStandings(NFL_TEAMS, full.played).map((s) => [s.id, s]));
    for (const week of weeks) {
      const split = splitSeason(rows, week);
      const seed = baseSeed + season * 100 + week;
      const run = (model: Model) =>
        simulatePlayoffs({
          teams: NFL_TEAMS,
          played: split.played,
          remaining: split.remaining,
          prob: winProbability(
            model,
            model === "elo" ? eloRatings(rows, previous, week) : undefined,
          ),
          sims,
          seed,
        });
      const elo = run("elo");
      const even = run("even");
      const evenBy = new Map(even.teams.map((t) => [t.id, t]));
      for (const t of elo.teams) {
        const v = evenBy.get(t.id);
        const f = final.get(t.id);
        if (!v || !f) throw new Error(`team ${t.id} missing`);
        out.forecasts.push({
          season,
          week,
          team: t.id,
          conference: t.conference,
          cluster: `${String(season)}:${t.conference}`,
          elo: { playoffs: t.playoffs, division: t.divisionTitle, topSeed: t.topSeed },
          even: { playoffs: v.playoffs, division: v.divisionTitle, topSeed: v.topSeed },
          outcome: {
            playoffs: f.conferenceRank <= PLAYOFF_SEEDS ? 1 : 0,
            division: f.divisionRank === 1 ? 1 : 0,
            topSeed: f.conferenceRank === 1 ? 1 : 0,
          },
        });
      }
      out.runs.push({
        season,
        week,
        played: split.played.length,
        remaining: split.remaining.length,
        scoreDependentShare: {
          elo: elo.scoreDependentSims / sims,
          even: even.scoreDependentSims / sims,
        },
      });
    }
  }
  return out;
}

const brier = (p: number, y: number) => (p - y) ** 2;
const clip = (p: number) => Math.min(1 - CLIP, Math.max(CLIP, p));
const logLoss = (p: number, y: number) => -Math.log(y === 1 ? clip(p) : 1 - clip(p));
const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
const mean = (xs: readonly number[]) =>
  xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : Number.NaN;

/**
 * Logistic regression of y on x (intercept, slope): Newton's method with
 * step halving, so it also converges when many forecasts sit near 0 or 1.
 * Null when the data cannot be fitted (fewer than three points, no spread,
 * or outcomes the forecast separates perfectly).
 */
export function logisticFit(
  x: readonly number[],
  y: readonly number[],
  idx?: readonly number[],
): { intercept: number; slope: number } | null {
  const ix = idx ?? x.map((_, i) => i);
  if (ix.length < 3) return null;
  const ll = (a: number, b: number) => {
    let s = 0;
    for (const i of ix) {
      const z = a + b * x[i];
      // log(1 + e^z) without overflow
      s += y[i] * z - (z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z)));
    }
    return s;
  };
  let a = 0;
  let b = 1;
  let cur = ll(a, b);
  for (let it = 0; it < 200; it += 1) {
    let g0 = 0;
    let g1 = 0;
    let h00 = 0;
    let h01 = 0;
    let h11 = 0;
    for (const i of ix) {
      const q = 1 / (1 + Math.exp(-(a + b * x[i])));
      const w = q * (1 - q);
      g0 += y[i] - q;
      g1 += (y[i] - q) * x[i];
      h00 += w;
      h01 += w * x[i];
      h11 += w * x[i] * x[i];
    }
    const det = h00 * h11 - h01 * h01;
    if (!(Math.abs(det) > 1e-12)) return null;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    let step = 1;
    let next = ll(a + da, b + db);
    while (!(next >= cur - 1e-12) && step > 1e-6) {
      step /= 2;
      next = ll(a + step * da, b + step * db);
    }
    a += step * da;
    b += step * db;
    cur = next;
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(b) > 50) return null;
    if (Math.abs(step * da) < 1e-9 && Math.abs(step * db) < 1e-9) return { intercept: a, slope: b };
  }
  return null;
}

function clusterIndex(keys: readonly string[]): number[][] {
  const by = new Map<string, number[]>();
  keys.forEach((k, i) => {
    const list = by.get(k);
    if (list) list.push(i);
    else by.set(k, [i]);
  });
  return [...by.values()];
}

const quantile = (sorted: readonly number[], q: number) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))];

export interface ClusteredMean {
  n: number;
  clusters: number;
  mean: number;
  lo: number;
  hi: number;
  /** Two-sided, +1 corrected, capped at 1. */
  p: number;
}

/** Mean with a cluster-bootstrap 95% interval and a two-sided p for mean = 0. */
export function clusteredMean(
  xs: readonly number[],
  keys: readonly string[],
  resamples = STUDY_RESAMPLES,
  seed = STUDY_SEED,
): ClusteredMean {
  if (xs.length === 0 || xs.length !== keys.length) throw new Error("no data to resample");
  const groups = clusterIndex(keys);
  const rnd = seededRandom(seed);
  const means: number[] = [];
  for (let r = 0; r < resamples; r += 1) {
    let s = 0;
    let n = 0;
    for (let k = 0; k < groups.length; k += 1) {
      for (const i of groups[Math.floor(rnd() * groups.length)]) {
        s += xs[i];
        n += 1;
      }
    }
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  const ge = means.filter((m) => m >= 0).length;
  const le = means.filter((m) => m <= 0).length;
  return {
    n: xs.length,
    clusters: groups.length,
    mean: mean(xs),
    lo: quantile(means, 0.025),
    hi: quantile(means, 0.975),
    p: Math.min(1, (2 * (Math.min(ge, le) + 1)) / (resamples + 1)),
  };
}

export type Verdict = "elo better" | "elo worse" | "no practical difference" | "inconclusive";

export interface Primary {
  diff: ClusteredMean;
  bySeason: { season: number; d: number }[];
  seasonsBelowZero: number;
  verdict: Verdict;
}

export function primaryTest(forecasts: readonly Forecast[], resamples = STUDY_RESAMPLES): Primary {
  const d = forecasts.map(
    (f) => brier(f.elo.playoffs, f.outcome.playoffs) - brier(f.even.playoffs, f.outcome.playoffs),
  );
  const diff = clusteredMean(
    d,
    forecasts.map((f) => f.cluster),
    resamples,
  );
  const bySeason = [...new Set(forecasts.map((f) => f.season))]
    .sort((a, b) => a - b)
    .map((season) => ({
      season,
      d: mean(d.filter((_, i) => forecasts[i].season === season)),
    }));
  const below = bySeason.filter((s) => s.d < 0).length;
  let verdict: Verdict = "inconclusive";
  if (diff.p <= ALPHA) {
    if (diff.mean <= -PRACTICAL_BRIER) {
      if (below >= Math.min(MIN_SEASONS_SAME_SIGN, bySeason.length)) verdict = "elo better";
    } else if (diff.mean >= PRACTICAL_BRIER) verdict = "elo worse";
    else verdict = "no practical difference";
  }
  return { diff, bySeason, seasonsBelowZero: below, verdict };
}

export interface Calibration {
  bands: { upTo: number; n: number; meanForecast: number | null; observed: number | null }[];
  error: number;
  intercept: number | null;
  slope: number | null;
  slopeLo: number | null;
  slopeHi: number | null;
  /** Bootstrap resamples where the fit did not converge. */
  failedFits: number;
  verdict:
    | "calibrated within what this sample can show"
    | "overconfident"
    | "underconfident"
    | "miscalibrated"
    | "slope not determinable";
}

export function calibration(
  forecasts: readonly Forecast[],
  model: Model = "elo",
  target: Target = "playoffs",
  resamples = STUDY_RESAMPLES,
  seed = STUDY_SEED,
): Calibration {
  const p = forecasts.map((f) => f[model][target]);
  const y = forecasts.map((f) => f.outcome[target] as number);
  const bandOf = (v: number) => {
    const i = BANDS.findIndex((edge, k) => (k === BANDS.length - 1 ? v <= edge : v < edge));
    return i < 0 ? BANDS.length - 1 : i;
  };
  const bands = BANDS.map((upTo, b) => {
    const ix = p.map((_, i) => i).filter((i) => bandOf(p[i]) === b);
    return {
      upTo,
      n: ix.length,
      meanForecast: ix.length ? mean(ix.map((i) => p[i])) : null,
      observed: ix.length ? mean(ix.map((i) => y[i])) : null,
    };
  });
  const error = bands.reduce(
    (s, b) =>
      b.meanForecast === null || b.observed === null
        ? s
        : s + (b.n / p.length) * Math.abs(b.meanForecast - b.observed),
    0,
  );
  const x = p.map(logit);
  const fit = logisticFit(x, y);
  const groups = clusterIndex(forecasts.map((f) => f.cluster));
  const rnd = seededRandom(seed + 1);
  const slopes: number[] = [];
  let failed = 0;
  for (let r = 0; r < resamples; r += 1) {
    const idx: number[] = [];
    for (let k = 0; k < groups.length; k += 1) {
      idx.push(...groups[Math.floor(rnd() * groups.length)]);
    }
    const f = logisticFit(x, y, idx);
    if (f && Number.isFinite(f.slope)) slopes.push(f.slope);
    else failed += 1;
  }
  slopes.sort((a, b) => a - b);
  const lo = slopes.length ? quantile(slopes, 0.025) : null;
  const hi = slopes.length ? quantile(slopes, 0.975) : null;
  // The slope criterion needs a fitted slope and an interval from (nearly) all
  // resamples. If the fit fails, or more than 1% of resamples cannot be
  // fitted, say so instead of judging on what is left.
  let verdict: Calibration["verdict"] = "slope not determinable";
  if (fit && lo !== null && hi !== null && failed <= MAX_FAILED_FIT_SHARE * resamples) {
    if (hi < 1) verdict = "overconfident";
    else if (lo > 1) verdict = "underconfident";
    else if (error <= MAX_CALIBRATION_ERROR)
      verdict = "calibrated within what this sample can show";
    else verdict = "miscalibrated";
  }
  return {
    bands,
    error,
    intercept: fit?.intercept ?? null,
    slope: fit?.slope ?? null,
    slopeLo: lo,
    slopeHi: hi,
    failedFits: failed,
    verdict,
  };
}

export interface Scores {
  n: number;
  brier: Record<Model | "baseRate", number>;
  logLoss: Record<Model | "baseRate", number>;
}

export function scores(forecasts: readonly Forecast[], target: Target): Scores {
  const y = forecasts.map((f) => f.outcome[target]);
  // the reference: the share of teams that reach each target
  const rate = target === "playoffs" ? BASE_RATE : target === "division" ? 1 / 4 : 1 / 16;
  const of = (ps: readonly number[], fn: (p: number, y: number) => number) =>
    mean(ps.map((p, i) => fn(p, y[i])));
  const elo = forecasts.map((f) => f.elo[target]);
  const even = forecasts.map((f) => f.even[target]);
  const base = forecasts.map(() => rate);
  return {
    n: forecasts.length,
    brier: { elo: of(elo, brier), even: of(even, brier), baseRate: of(base, brier) },
    logLoss: { elo: of(elo, logLoss), even: of(even, logLoss), baseRate: of(base, logLoss) },
  };
}

export interface Analysis {
  primary: Primary;
  calibration: Calibration;
  overall: Record<Target, Scores>;
  byWeek: { week: number; scores: Record<Target, Scores> }[];
  bySeason: { season: number; scores: Record<Target, Scores> }[];
}

const allTargets = (fs: readonly Forecast[]): Record<Target, Scores> => ({
  playoffs: scores(fs, "playoffs"),
  division: scores(fs, "division"),
  topSeed: scores(fs, "topSeed"),
});

export function analyse(forecasts: readonly Forecast[], resamples = STUDY_RESAMPLES): Analysis {
  const uniq = (xs: readonly number[]) => [...new Set(xs)].sort((a, b) => a - b);
  return {
    primary: primaryTest(forecasts, resamples),
    calibration: calibration(forecasts, "elo", "playoffs", resamples),
    overall: allTargets(forecasts),
    byWeek: uniq(forecasts.map((f) => f.week)).map((week) => ({
      week,
      scores: allTargets(forecasts.filter((f) => f.week === week)),
    })),
    bySeason: uniq(forecasts.map((f) => f.season)).map((season) => ({
      season,
      scores: allTargets(forecasts.filter((f) => f.season === season)),
    })),
  };
}
