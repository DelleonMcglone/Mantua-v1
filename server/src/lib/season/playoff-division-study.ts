/**
 * EXP-042 — Elo for the division title and the top seed
 * (docs/experiments/exp-042-division-topseed-preregistration.md).
 *
 * The fixed-rating Elo simulation against the coin-flip simulation, both
 * exactly as in EXP-040, on sealed seasons 2002–2005. Outcomes come from
 * nflseedR's final standings, not from Mantua's tiebreak engine; the
 * engine and the actual playoff field are reported as checks.
 *
 * Every number here is fixed by the registration. Research only (D-163):
 * nothing in production imports this. Pure: the caller reads the files.
 */
import { nflStandings } from "./nfl-tiebreak.ts";
import {
  ALPHA,
  BANDS,
  calibration,
  CLIP,
  clusteredMean,
  MAX_CALIBRATION_ERROR,
  type Calibration,
  type ClusteredMean,
  type Forecast,
  type Target,
} from "./playoff-odds-study.ts";
import { NFL_TEAMS, splitSeason, type ScheduleRow } from "./playoff-sim-input.ts";
import { holm, simulateCheckpoint } from "./playoff-uncertainty-study.ts";
import { DEFAULT_ELO } from "../forecast/elo.ts";

export const D_SEED = 20261224;
export const D_SIMS = 20_000;
export const D_RESAMPLES = 10_000;
export const D_SEASONS: readonly number[] = [2002, 2003, 2004, 2005];
export const D_WEEKS: readonly number[] = [3, 6, 9, 12, 15];
export const D_MIN_SEASONS_SAME_SIGN = 3;
/** Six teams a conference qualified in these seasons. */
export const D_PLAYOFF_SEEDS = 6;
/** The share of teams that reach each target. */
export const D_BASE_RATE: Readonly<Record<Target, number>> = {
  playoffs: D_PLAYOFF_SEEDS / 16,
  division: 1 / 4,
  topSeed: 1 / 16,
};
/** 2% of the base-rate Brier score of the target (0.1875 and 0.0586). */
export const D_PRACTICAL: Readonly<Record<"division" | "topSeed", number>> = {
  division: 0.00375,
  topSeed: 0.00117,
};

/** A team's final place from the reference standings. */
export interface ReferenceRank {
  divisionRank: number;
  conferenceRank: number;
}

export interface SeasonCheck {
  season: number;
  /** The engine's division winners and top seeds equal the reference's. */
  engineAgrees: boolean;
  engineDiffers: string[];
  /** The reference's top six per conference equal the teams that played a postseason game. */
  fieldAgrees: boolean;
  referenceOnly: string[];
  actualOnly: string[];
}

export interface DivisionBuild {
  /** `playoffs` is the probability of finishing as seed 1 to 6, against having played a postseason game. */
  forecasts: Forecast[];
  checks: SeasonCheck[];
  runs: { season: number; week: number; played: number; remaining: number }[];
  scoreDependentShare: { season: number; week: number; elo: number; even: number }[];
}

export interface DivisionConfig {
  seasons?: readonly number[];
  weeks?: readonly number[];
  sims?: number;
  seed?: number;
}

/**
 * @param bySeason regular-season rows per season; the season before a
 *   scored one seeds its ratings
 * @param reference per season, each team's final division and conference rank
 * @param playoffTeams per season, the teams that played a postseason game
 */
export function buildDivision(
  bySeason: ReadonlyMap<number, readonly ScheduleRow[]>,
  reference: ReadonlyMap<number, ReadonlyMap<string, ReferenceRank>>,
  playoffTeams: ReadonlyMap<number, ReadonlySet<string>>,
  cfg: DivisionConfig = {},
): DivisionBuild {
  const out: DivisionBuild = { forecasts: [], checks: [], runs: [], scoreDependentShare: [] };
  const sims = cfg.sims ?? D_SIMS;
  for (const season of cfg.seasons ?? D_SEASONS) {
    const games = bySeason.get(season);
    const ref = reference.get(season);
    const actual = playoffTeams.get(season);
    if (!games || !ref || !actual) throw new Error(`season ${String(season)} is incomplete`);
    if (ref.size !== NFL_TEAMS.length)
      throw new Error(`${String(season)}: ${String(ref.size)} reference teams, expected 32`);
    if (actual.size !== 2 * D_PLAYOFF_SEEDS)
      throw new Error(`${String(season)}: ${String(actual.size)} playoff teams, expected 12`);
    const rank = (id: string): ReferenceRank => {
      const r = ref.get(id);
      if (!r) throw new Error(`${String(season)}: no reference rank for ${id}`);
      return r;
    };
    const previous = bySeason.get(season - 1) ?? [];
    const full = splitSeason(games);
    if (full.remaining.length > 0) throw new Error(`season ${String(season)} is not finished`);

    const engine = nflStandings(NFL_TEAMS, full.played);
    const engineDiffers = engine
      .filter(
        (s) =>
          (s.divisionRank === 1) !== (rank(s.id).divisionRank === 1) ||
          (s.conferenceRank === 1) !== (rank(s.id).conferenceRank === 1),
      )
      .map((s) => s.id)
      .sort();
    const refField = NFL_TEAMS.filter((t) => rank(t.id).conferenceRank <= D_PLAYOFF_SEEDS).map(
      (t) => t.id,
    );
    const referenceOnly = refField.filter((id) => !actual.has(id)).sort();
    const actualOnly = [...actual].filter((id) => !refField.includes(id)).sort();
    out.checks.push({
      season,
      engineAgrees: engineDiffers.length === 0,
      engineDiffers,
      fieldAgrees: referenceOnly.length === 0 && actualOnly.length === 0,
      referenceOnly,
      actualOnly,
    });

    for (const week of cfg.weeks ?? D_WEEKS) {
      const run = (model: "elo" | "even") =>
        simulateCheckpoint(games, previous, week, model, 0, { sims, seed: cfg.seed ?? D_SEED });
      const elo = run("elo");
      const even = run("even");
      const evenBy = new Map(even.teams.map((t) => [t.id, t]));
      const probs = (t: (typeof elo.teams)[number]): Record<Target, number> => ({
        playoffs: t.seeds.slice(0, D_PLAYOFF_SEEDS).reduce((s, x) => s + x, 0),
        division: t.divisionTitle,
        topSeed: t.topSeed,
      });
      for (const t of elo.teams) {
        const v = evenBy.get(t.id);
        if (!v) throw new Error(`team ${t.id} missing`);
        const r = rank(t.id);
        out.forecasts.push({
          season,
          week,
          team: t.id,
          conference: t.conference,
          cluster: `${String(season)}:${t.conference}`,
          elo: probs(t),
          even: probs(v),
          outcome: {
            playoffs: actual.has(t.id) ? 1 : 0,
            division: r.divisionRank === 1 ? 1 : 0,
            topSeed: r.conferenceRank === 1 ? 1 : 0,
          },
        });
      }
      out.runs.push({ season, week, played: elo.playedGames, remaining: elo.remainingGames });
      out.scoreDependentShare.push({
        season,
        week,
        elo: elo.scoreDependentSims / sims,
        even: even.scoreDependentSims / sims,
      });
    }
  }
  return out;
}

const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const brier = (p: number, y: number) => (p - y) ** 2;
const clip = (p: number) => Math.min(1 - CLIP, Math.max(CLIP, p));
const logLoss = (p: number, y: number) => -Math.log(y === 1 ? clip(p) : 1 - clip(p));
const diffs = (fs: readonly Forecast[], target: Target) =>
  fs.map((f) => brier(f.elo[target], f.outcome[target]) - brier(f.even[target], f.outcome[target]));

export type DivisionVerdict =
  | "elo better"
  | "elo worse"
  | "no practical difference"
  | "inconclusive";

export interface DivisionTest {
  target: "division" | "topSeed";
  practical: number;
  diff: ClusteredMean;
  adjustedP: number;
  bySeason: { season: number; d: number }[];
  seasonsBelowZero: number;
  verdict: DivisionVerdict;
}

export interface TargetScores {
  n: number;
  brier: { elo: number; even: number; baseRate: number };
  logLoss: { elo: number; even: number; baseRate: number };
}

export function targetScores(fs: readonly Forecast[], target: Target): TargetScores {
  const rate = D_BASE_RATE[target];
  const table = (fn: (p: number, y: number) => number) => ({
    elo: mean(fs.map((f) => fn(f.elo[target], f.outcome[target]))),
    even: mean(fs.map((f) => fn(f.even[target], f.outcome[target]))),
    baseRate: mean(fs.map((f) => fn(rate, f.outcome[target]))),
  });
  return { n: fs.length, brier: table(brier), logLoss: table(logLoss) };
}

const allTargets = (fs: readonly Forecast[]): Record<Target, TargetScores> => ({
  playoffs: targetScores(fs, "playoffs"),
  division: targetScores(fs, "division"),
  topSeed: targetScores(fs, "topSeed"),
});

export interface DivisionAnalysis {
  h1: DivisionTest;
  h2: DivisionTest;
  calibration: Record<"division" | "topSeed", Calibration>;
  /** Not tested: H1 again with one cluster per season and division. */
  h1ByDivisionCluster: ClusteredMean;
  /** Not tested: seed 1 to 6 against having played a postseason game. */
  playoffs: { diff: ClusteredMean; bySeason: { season: number; d: number }[] };
  overall: Record<Target, TargetScores>;
  byWeek: { week: number; scores: Record<Target, TargetScores> }[];
  bySeason: { season: number; scores: Record<Target, TargetScores> }[];
}

export function analyseDivision(
  forecasts: readonly Forecast[],
  resamples = D_RESAMPLES,
  minSeasons = D_MIN_SEASONS_SAME_SIGN,
): DivisionAnalysis {
  const seasons = [...new Set(forecasts.map((f) => f.season))].sort((a, b) => a - b);
  const weeks = [...new Set(forecasts.map((f) => f.week))].sort((a, b) => a - b);
  const keys = forecasts.map((f) => f.cluster);
  const seasonDiffs = (target: Target) =>
    seasons.map((season) => ({
      season,
      d: mean(
        diffs(
          forecasts.filter((f) => f.season === season),
          target,
        ),
      ),
    }));
  const raw = (["division", "topSeed"] as const).map((target) => ({
    target,
    diff: clusteredMean(diffs(forecasts, target), keys, resamples, D_SEED),
    bySeason: seasonDiffs(target),
  }));
  const adjusted = holm(raw.map((r) => r.diff.p));
  const [h1, h2] = raw.map((r, i): DivisionTest => {
    const practical = D_PRACTICAL[r.target];
    const below = r.bySeason.filter((s) => s.d < 0).length;
    const d = r.diff.mean;
    let verdict: DivisionVerdict = "inconclusive";
    if (adjusted[i] <= ALPHA) {
      if (d <= -practical) verdict = below >= minSeasons ? "elo better" : "inconclusive";
      else if (d >= practical) verdict = "elo worse";
      else verdict = "no practical difference";
    }
    return {
      target: r.target,
      practical,
      diff: r.diff,
      adjustedP: adjusted[i],
      bySeason: r.bySeason,
      seasonsBelowZero: below,
      verdict,
    };
  });
  const divisionOf = new Map(NFL_TEAMS.map((t) => [t.id, t.division]));
  return {
    h1,
    h2,
    // calibration() draws its resamples from seed + 1
    calibration: {
      division: calibration(forecasts, "elo", "division", resamples, D_SEED),
      topSeed: calibration(forecasts, "elo", "topSeed", resamples, D_SEED),
    },
    h1ByDivisionCluster: clusteredMean(
      diffs(forecasts, "division"),
      forecasts.map((f) => `${String(f.season)}:${divisionOf.get(f.team) ?? f.conference}`),
      resamples,
      D_SEED,
    ),
    playoffs: {
      diff: clusteredMean(diffs(forecasts, "playoffs"), keys, resamples, D_SEED),
      bySeason: seasonDiffs("playoffs"),
    },
    overall: allTargets(forecasts),
    byWeek: weeks.map((week) => ({
      week,
      scores: allTargets(forecasts.filter((f) => f.week === week)),
    })),
    bySeason: seasons.map((season) => ({
      season,
      scores: allTargets(forecasts.filter((f) => f.season === season)),
    })),
  };
}

export const D_REGISTERED = {
  seed: D_SEED,
  sims: D_SIMS,
  resamples: D_RESAMPLES,
  seasons: D_SEASONS,
  weeks: D_WEEKS,
  alpha: ALPHA,
  practical: D_PRACTICAL,
  minSeasonsSameSign: D_MIN_SEASONS_SAME_SIGN,
  baseRate: D_BASE_RATE,
  maxCalibrationError: MAX_CALIBRATION_ERROR,
  bands: BANDS,
  clip: CLIP,
  elo: DEFAULT_ELO,
} as const;
