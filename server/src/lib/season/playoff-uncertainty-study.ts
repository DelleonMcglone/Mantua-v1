/**
 * EXP-041 — rating uncertainty in the NFL playoff simulation
 * (docs/experiments/exp-041-rating-uncertainty-preregistration.md).
 *
 * The model: EXP-040's Elo simulation, except that each simulated season
 * replaces every team's rating by `rating + sigma * z`, z a standard
 * normal draw per team, held for that season's games and bracket. With
 * sigma 0 it is EXP-040's simulation exactly.
 *
 * Stage 1 chooses sigma from a fixed grid on the development seasons
 * (2021–2025, already scored by EXP-040). Stage 2 tests the frozen sigma
 * once on sealed seasons 2011–2019: the probability of finishing as seed
 * 1 to 6 against whether the team played a postseason game.
 *
 * Every number here is fixed by the registration. Research only (D-163):
 * nothing in production imports this. Pure: the caller reads the rows.
 */
import { seededRandom } from "../calibration/random.ts";
import { DEFAULT_ELO, eloExpectedHome } from "../forecast/elo.ts";
import { nflStandings } from "./nfl-tiebreak.ts";
import {
  ALPHA,
  BANDS,
  calibration,
  CLIP,
  clusteredMean,
  MAX_CALIBRATION_ERROR,
  PRACTICAL_BRIER,
  type Calibration,
  type ClusteredMean,
  type Forecast,
} from "./playoff-odds-study.ts";
import {
  eloRatings,
  NFL_TEAMS,
  splitSeason,
  winProbability,
  type ScheduleRow,
} from "./playoff-sim-input.ts";
import { PLAYOFF_SEEDS, simulatePlayoffs, type WinProbability } from "./playoff-sim.ts";

export const U_SEED = 20261222;
/** The rating draws use their own stream: simulation seed + this. */
export const DRAW_SEED_OFFSET = 500_000;
export const U_SIMS = 20_000;
export const U_RESAMPLES = 10_000;
export const SIGMA_GRID: readonly number[] = [0, 25, 50, 75, 100, 125, 150, 200];
/** Brier scores this close count as tied; the smaller sigma wins. */
export const SIGMA_TIE = 0.0001;
export const DEV_SEASONS: readonly number[] = [2021, 2022, 2023, 2024, 2025];
export const TEST_SEASONS: readonly number[] = [
  2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019,
];
export const U_WEEKS: readonly number[] = [3, 6, 9, 12, 15];
/** Teams a conference sent to the playoffs before 2020. */
export const TEST_PLAYOFF_SEEDS = 6;
export const TEST_BASE_RATE = TEST_PLAYOFF_SEEDS / 16;
export const TEST_MIN_SEASONS_SAME_SIGN = 7;

/**
 * The sigma frozen by Stage 1 (run 2026-12-19 at 6b129883, Amendment 1 of
 * the registration; grid in docs/experiments/exp-041-artifacts). It is not
 * revisited. Stage 2 refuses to run while this is null.
 */
export const FROZEN_SIGMA: number | null = 150;

export type UModel = "eloU" | "elo" | "even";
export const U_MODELS: readonly UModel[] = ["eloU", "elo", "even"];

/** One standard normal draw (Box–Muller, cosine branch, two uniforms). */
export function standardNormal(rnd: () => number): number {
  const u1 = 1 - rnd(); // (0, 1]
  const u2 = rnd();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * The per-season win probability of the uncertainty model. Each call
 * draws one rating per team, in `NFL_TEAMS` order, from one seeded
 * stream, so it must be called once per simulation, in order.
 */
export function uncertainProb(
  ratings: ReadonlyMap<string, number>,
  sigma: number,
  drawSeed: number,
): (sim: number) => WinProbability {
  if (!(sigma >= 0)) throw new Error("sigma must be zero or more");
  const rnd = seededRandom(drawSeed);
  return () => {
    const drawn = new Map<string, number>();
    for (const t of NFL_TEAMS) {
      const z = standardNormal(rnd);
      drawn.set(t.id, (ratings.get(t.id) ?? DEFAULT_ELO.base) + sigma * z);
    }
    return (home, away, neutral) =>
      eloExpectedHome(
        drawn.get(home) ?? DEFAULT_ELO.base,
        drawn.get(away) ?? DEFAULT_ELO.base,
        neutral ? 0 : DEFAULT_ELO.home,
      );
  };
}

export interface CheckpointConfig {
  sims?: number;
  seed?: number;
}

/** One checkpoint's simulation for one model; sigma is read only by `eloU`. */
export function simulateCheckpoint(
  rows: readonly ScheduleRow[],
  previous: readonly ScheduleRow[],
  week: number,
  model: UModel,
  sigma: number,
  cfg: CheckpointConfig = {},
) {
  if (rows.length === 0) throw new Error("no games");
  const season = rows[0].season;
  const split = splitSeason(rows, week);
  const seed = (cfg.seed ?? U_SEED) + season * 100 + week;
  const ratings = model === "even" ? undefined : eloRatings(rows, previous, week);
  return simulatePlayoffs({
    teams: NFL_TEAMS,
    played: split.played,
    remaining: split.remaining,
    prob: winProbability(model === "even" ? "even" : "elo", ratings),
    ...(model === "eloU" && ratings
      ? { seasonProb: uncertainProb(ratings, sigma, seed + DRAW_SEED_OFFSET) }
      : {}),
    sims: cfg.sims ?? U_SIMS,
    seed,
  });
}

const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const brier = (p: number, y: number) => (p - y) ** 2;
const clip = (p: number) => Math.min(1 - CLIP, Math.max(CLIP, p));
const logLoss = (p: number, y: number) => -Math.log(y === 1 ? clip(p) : 1 - clip(p));

// ───────────────────────────── Stage 1 ─────────────────────────────

export interface GridRow {
  sigma: number;
  n: number;
  brier: number;
  logLoss: number;
  byWeek: { week: number; brier: number }[];
  bySeason: { season: number; brier: number }[];
}

export interface GridResult {
  rows: GridRow[];
  chosen: number;
  /** True when the rule picked zero: the experiment stops and Stage 2 is not run. */
  stop: boolean;
}

/** The registered rule: lowest Brier, a tie within `SIGMA_TIE` to the smaller sigma. */
export function chooseSigma(rows: readonly { sigma: number; brier: number }[]): number {
  if (rows.length === 0) throw new Error("no grid rows");
  const best = Math.min(...rows.map((r) => r.brier));
  return Math.min(...rows.filter((r) => r.brier <= best + SIGMA_TIE).map((r) => r.sigma));
}

export interface GridConfig extends CheckpointConfig {
  seasons?: readonly number[];
  weeks?: readonly number[];
  grid?: readonly number[];
}

/**
 * Stage 1: the playoff Brier score (seven seeds, outcome from the final
 * standings, as EXP-040 scored it) of the uncertainty model at each sigma.
 */
export function sigmaGrid(
  bySeason: ReadonlyMap<number, readonly ScheduleRow[]>,
  cfg: GridConfig = {},
): GridResult {
  const seasons = cfg.seasons ?? DEV_SEASONS;
  const weeks = cfg.weeks ?? U_WEEKS;
  const rows: GridRow[] = [];
  for (const sigma of cfg.grid ?? SIGMA_GRID) {
    const cells: { season: number; week: number; b: number; l: number }[] = [];
    for (const season of seasons) {
      const games = bySeason.get(season);
      if (!games) throw new Error(`no games for season ${String(season)}`);
      const full = splitSeason(games);
      if (full.remaining.length > 0) throw new Error(`season ${String(season)} is not finished`);
      const final = new Map(nflStandings(NFL_TEAMS, full.played).map((s) => [s.id, s]));
      for (const week of weeks) {
        const sim = simulateCheckpoint(
          games,
          bySeason.get(season - 1) ?? [],
          week,
          "eloU",
          sigma,
          cfg,
        );
        for (const t of sim.teams) {
          const f = final.get(t.id);
          if (!f) throw new Error(`team ${t.id} missing`);
          const y = f.conferenceRank <= PLAYOFF_SEEDS ? 1 : 0;
          cells.push({ season, week, b: brier(t.playoffs, y), l: logLoss(t.playoffs, y) });
        }
      }
    }
    rows.push({
      sigma,
      n: cells.length,
      brier: mean(cells.map((c) => c.b)),
      logLoss: mean(cells.map((c) => c.l)),
      byWeek: weeks.map((week) => ({
        week,
        brier: mean(cells.filter((c) => c.week === week).map((c) => c.b)),
      })),
      bySeason: seasons.map((season) => ({
        season,
        brier: mean(cells.filter((c) => c.season === season).map((c) => c.b)),
      })),
    });
  }
  const chosen = chooseSigma(rows);
  return { rows, chosen, stop: chosen === 0 };
}

// ───────────────────────────── Stage 2 ─────────────────────────────

export type TestTarget = "playoffs" | "division" | "topSeed";

export interface TestForecast {
  season: number;
  week: number;
  team: string;
  conference: string;
  cluster: string;
  /** `playoffs` is the probability of finishing as seed 1 to 6. */
  p: Record<UModel, Record<TestTarget, number>>;
  /** `playoffs`: played a postseason game. The other two: the engine's final standings. */
  outcome: Record<TestTarget, 0 | 1>;
}

export interface EngineCheck {
  season: number;
  /** The engine's final top six per conference equals the actual playoff field. */
  agrees: boolean;
  engineOnly: string[];
  actualOnly: string[];
}

export interface TestBuild {
  forecasts: TestForecast[];
  engine: EngineCheck[];
  runs: { season: number; week: number; played: number; remaining: number }[];
}

export interface TestConfig extends CheckpointConfig {
  seasons?: readonly number[];
  weeks?: readonly number[];
}

/**
 * Stage 2 forecasts.
 * @param bySeason regular-season rows per season; the season before a
 *   scored one seeds its ratings
 * @param playoffTeams per season, the teams that played a postseason game
 */
export function buildTest(
  bySeason: ReadonlyMap<number, readonly ScheduleRow[]>,
  playoffTeams: ReadonlyMap<number, ReadonlySet<string>>,
  sigma: number,
  cfg: TestConfig = {},
): TestBuild {
  const out: TestBuild = { forecasts: [], engine: [], runs: [] };
  for (const season of cfg.seasons ?? TEST_SEASONS) {
    const games = bySeason.get(season);
    const actual = playoffTeams.get(season);
    if (!games || !actual) throw new Error(`no games or playoff field for ${String(season)}`);
    if (actual.size !== 2 * TEST_PLAYOFF_SEEDS)
      throw new Error(`${String(season)}: ${String(actual.size)} playoff teams, expected 12`);
    const previous = bySeason.get(season - 1) ?? [];
    const full = splitSeason(games);
    if (full.remaining.length > 0) throw new Error(`season ${String(season)} is not finished`);
    const final = new Map(nflStandings(NFL_TEAMS, full.played).map((s) => [s.id, s]));
    const engineField = [...final.values()]
      .filter((s) => s.conferenceRank <= TEST_PLAYOFF_SEEDS)
      .map((s) => s.id);
    const engineOnly = engineField.filter((id) => !actual.has(id)).sort();
    const actualOnly = [...actual].filter((id) => !engineField.includes(id)).sort();
    out.engine.push({
      season,
      agrees: engineOnly.length === 0 && actualOnly.length === 0,
      engineOnly,
      actualOnly,
    });
    for (const week of cfg.weeks ?? U_WEEKS) {
      const sims = Object.fromEntries(
        U_MODELS.map((m) => [
          m,
          new Map(
            simulateCheckpoint(games, previous, week, m, sigma, cfg).teams.map((t) => [t.id, t]),
          ),
        ]),
      ) as Record<UModel, Map<string, ReturnType<typeof simulatePlayoffs>["teams"][number]>>;
      for (const team of NFL_TEAMS) {
        const f = final.get(team.id);
        if (!f) throw new Error(`team ${team.id} missing`);
        const of = (m: UModel): Record<TestTarget, number> => {
          const t = sims[m].get(team.id);
          if (!t) throw new Error(`team ${team.id} missing from ${m}`);
          return {
            playoffs: t.seeds.slice(0, TEST_PLAYOFF_SEEDS).reduce((s, x) => s + x, 0),
            division: t.divisionTitle,
            topSeed: t.topSeed,
          };
        };
        out.forecasts.push({
          season,
          week,
          team: team.id,
          conference: team.conference,
          cluster: `${String(season)}:${team.conference}`,
          p: { eloU: of("eloU"), elo: of("elo"), even: of("even") },
          outcome: {
            playoffs: actual.has(team.id) ? 1 : 0,
            division: f.divisionRank === 1 ? 1 : 0,
            topSeed: f.conferenceRank === 1 ? 1 : 0,
          },
        });
      }
      const split = splitSeason(games, week);
      out.runs.push({
        season,
        week,
        played: split.played.length,
        remaining: split.remaining.length,
      });
    }
  }
  return out;
}

/** Holm's step-down adjustment, returned in the input order. */
export function holm(ps: readonly number[]): number[] {
  const order = ps.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const out = new Array<number>(ps.length).fill(1);
  let running = 0;
  order.forEach(({ p, i }, rank) => {
    running = Math.max(running, Math.min(1, (ps.length - rank) * p));
    out[i] = running;
  });
  return out;
}

export type TestVerdict = "better" | "worse" | "no practical difference" | "inconclusive";

export interface Comparison {
  name: string;
  diff: ClusteredMean;
  adjustedP: number;
  bySeason: { season: number; d: number }[];
  seasonsBelowZero: number;
  verdict: TestVerdict;
}

const diffs = (fs: readonly TestForecast[], a: UModel, b: UModel) =>
  fs.map(
    (f) => brier(f.p[a].playoffs, f.outcome.playoffs) - brier(f.p[b].playoffs, f.outcome.playoffs),
  );

function verdictOf(d: number, adjustedP: number, below: number, needed: number): TestVerdict {
  if (adjustedP > ALPHA) return "inconclusive";
  if (d <= -PRACTICAL_BRIER) return below >= needed ? "better" : "inconclusive";
  if (d >= PRACTICAL_BRIER) return "worse";
  return "no practical difference";
}

export interface ModelScores {
  n: number;
  brier: Record<UModel | "baseRate", number>;
  logLoss: Record<UModel | "baseRate", number>;
}

export function testScores(fs: readonly TestForecast[], target: TestTarget): ModelScores {
  const rate = target === "playoffs" ? TEST_BASE_RATE : target === "division" ? 1 / 4 : 1 / 16;
  const of = (fn: (p: number, y: number) => number, pick: (f: TestForecast) => number) =>
    mean(fs.map((f) => fn(pick(f), f.outcome[target])));
  const table = (fn: (p: number, y: number) => number) => ({
    eloU: of(fn, (f) => f.p.eloU[target]),
    elo: of(fn, (f) => f.p.elo[target]),
    even: of(fn, (f) => f.p.even[target]),
    baseRate: of(fn, () => rate),
  });
  return { n: fs.length, brier: table(brier), logLoss: table(logLoss) };
}

/** The EXP-040 calibration, unchanged, applied to one model's seed-1-to-6 forecast. */
export function testCalibration(
  fs: readonly TestForecast[],
  model: UModel,
  resamples = U_RESAMPLES,
  seed = U_SEED,
): Calibration {
  const adapted: Forecast[] = fs.map((f) => ({
    season: f.season,
    week: f.week,
    team: f.team,
    conference: f.conference,
    cluster: f.cluster,
    elo: f.p[model],
    even: f.p.even,
    outcome: f.outcome,
  }));
  // calibration() draws its resamples from seed + 1
  return calibration(adapted, "elo", "playoffs", resamples, seed);
}

export type Reading =
  | "supported, and useful beyond the schedule"
  | "supported"
  | "improved, still miscalibrated"
  | "not supported";

export interface TestAnalysis {
  h1: Comparison;
  h2: Comparison;
  calibration: Record<UModel, Calibration>;
  reading: Reading;
  /** Not tested: the fixed-rating simulation against the coin flip on these seasons. */
  eloVsEven: { diff: ClusteredMean; bySeason: { season: number; d: number }[] };
  overall: Record<TestTarget, ModelScores>;
  byWeek: { week: number; scores: Record<TestTarget, ModelScores> }[];
  bySeason: { season: number; scores: Record<TestTarget, ModelScores> }[];
}

const allTargets = (fs: readonly TestForecast[]): Record<TestTarget, ModelScores> => ({
  playoffs: testScores(fs, "playoffs"),
  division: testScores(fs, "division"),
  topSeed: testScores(fs, "topSeed"),
});

export function analyseTest(
  forecasts: readonly TestForecast[],
  resamples = U_RESAMPLES,
  minSeasons = TEST_MIN_SEASONS_SAME_SIGN,
): TestAnalysis {
  const seasons = [...new Set(forecasts.map((f) => f.season))].sort((a, b) => a - b);
  const weeks = [...new Set(forecasts.map((f) => f.week))].sort((a, b) => a - b);
  const keys = forecasts.map((f) => f.cluster);
  const seasonDiffs = (a: UModel, b: UModel) =>
    seasons.map((season) => ({
      season,
      d: mean(
        diffs(
          forecasts.filter((f) => f.season === season),
          a,
          b,
        ),
      ),
    }));
  const raw = [
    { name: "eloU - elo", a: "eloU" as const, b: "elo" as const },
    { name: "eloU - even", a: "eloU" as const, b: "even" as const },
  ].map((c) => ({
    ...c,
    diff: clusteredMean(diffs(forecasts, c.a, c.b), keys, resamples, U_SEED),
    bySeason: seasonDiffs(c.a, c.b),
  }));
  const adjusted = holm(raw.map((r) => r.diff.p));
  const [h1, h2] = raw.map((r, i): Comparison => {
    const below = r.bySeason.filter((s) => s.d < 0).length;
    return {
      name: r.name,
      diff: r.diff,
      adjustedP: adjusted[i],
      bySeason: r.bySeason,
      seasonsBelowZero: below,
      verdict: verdictOf(r.diff.mean, adjusted[i], below, minSeasons),
    };
  });
  const cal: Record<UModel, Calibration> = {
    eloU: testCalibration(forecasts, "eloU", resamples),
    elo: testCalibration(forecasts, "elo", resamples),
    even: testCalibration(forecasts, "even", resamples),
  };
  const calibrated = cal.eloU.verdict === "calibrated within what this sample can show";
  let reading: Reading = "not supported";
  if (h1.verdict === "better") {
    if (calibrated) {
      reading = h2.verdict === "better" ? "supported, and useful beyond the schedule" : "supported";
    } else if (cal.eloU.verdict === "overconfident" || cal.eloU.verdict === "underconfident") {
      reading = "improved, still miscalibrated";
    }
  }
  return {
    h1,
    h2,
    calibration: cal,
    reading,
    eloVsEven: {
      diff: clusteredMean(diffs(forecasts, "elo", "even"), keys, resamples, U_SEED),
      bySeason: seasonDiffs("elo", "even"),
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

export const REGISTERED = {
  seed: U_SEED,
  drawSeedOffset: DRAW_SEED_OFFSET,
  sims: U_SIMS,
  resamples: U_RESAMPLES,
  grid: SIGMA_GRID,
  sigmaTie: SIGMA_TIE,
  devSeasons: DEV_SEASONS,
  testSeasons: TEST_SEASONS,
  weeks: U_WEEKS,
  testPlayoffSeeds: TEST_PLAYOFF_SEEDS,
  alpha: ALPHA,
  practicalBrier: PRACTICAL_BRIER,
  minSeasonsSameSign: TEST_MIN_SEASONS_SAME_SIGN,
  maxCalibrationError: MAX_CALIBRATION_ERROR,
  bands: BANDS,
  clip: CLIP,
  elo: DEFAULT_ELO,
} as const;
