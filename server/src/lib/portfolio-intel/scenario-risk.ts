/**
 * PORT-01 / PORT-03 — scenario risk from the dependency model.
 *
 * Each event has a hidden standard normal variable. Its outcomes sit on a
 * line from the home side's best result to the away side's best, cut at
 * the cumulative outcome probabilities, so each outcome keeps its own
 * probability and exactly one happens (a Gaussian copula over events, the
 * multi-outcome form of `scenarios/slate-risk.ts`, with its numerical
 * pieces reused). Every position on the event pays what it pays in that
 * outcome, so mutually exclusive outcomes are exact in every path.
 *
 * Two runs, same seed:
 *   central       correlations between events from the fitted model
 *   conservative  the same, except that every pair the model has no
 *                 evidence for is given the fallback correlation, signed
 *                 so the two exposures lose together
 * Events that cannot be simulated add their largest loss to every path of
 * both runs. Limits and budgets should be checked against the
 * conservative run.
 *
 * Exact figures (no simulation): expected P&L, the worst case and the
 * best case. Seeded: the same inputs give the same output.
 *
 * The bad-week percentile is the risk policy's and must be passed by the
 * code that read the policy: there is no default, and a value outside
 * (0, 0.5] is refused. The number of paths has a floor and a ceiling and
 * the fallback correlation a floor, so no option can make a run less
 * conservative; a correlation that is not a number in −1 to 1 is refused,
 * never simulated. Only the stored correlation models give an estimate; a
 * pair under any other model carries the fallback (`dependency.ts`).
 */

import { seededRandom } from "../calibration/random.ts";
import { leagueHomeRho } from "../exposure/correlation-model.ts";
import { cholesky, inverseNormal, normalFrom } from "../scenarios/gaussian.ts";
import { RISK_SEED, RISK_SIMULATIONS } from "../scenarios/slate-risk.ts";
import { dependencyModel, pairDependence, storedOnly, type Models } from "./dependency.ts";
import { cmp, r2, r4, r6, type IntelEvent, type IntelPosition } from "./types.ts";

/** The fewest paths a run may use: below this the tail of a 5% bad week rests on a handful of paths. */
export const MIN_SIMULATIONS = 1000;
/** The most paths a run may use: a bound on the work one call can ask for. */
export const MAX_SIMULATIONS = 200_000;

/** The one thing a caller may choose about a run. Everything else is the policy's or fixed here. */
export interface RiskOptions {
  seed?: number;
}

/**
 * What `jointRisk` takes. The percentile is required and has no default:
 * it is the risk policy's `badWeekPercentile`, passed by the code that
 * read the policy, never a caller's choice. The number of paths and the
 * fallback correlation can be raised, not lowered below their floors.
 */
export interface RunOptions extends RiskOptions {
  percentile: number;
  /** Raised to `MIN_SIMULATIONS` when lower. */
  simulations?: number;
  /** Never taken below `DEFAULT_FALLBACK_RHO`. */
  fallbackRho?: number;
}

/** Why a bad-week percentile cannot be used, or null: it must be a share of weeks in (0, 0.5]. */
export function percentileProblem(q: unknown): string | null {
  return typeof q === "number" && Number.isFinite(q) && q > 0 && q <= 0.5
    ? null
    : `the bad-week percentile must be a number above 0 and at most 0.5, got ${String(q)}`;
}

export interface RiskNumbers {
  expectedPnlUsd: number;
  probabilityOfLoss: number;
  /** The P&L at the bad-week percentile. */
  badWeekUsd: number;
  /** The mean P&L of the paths at or below the percentile. */
  expectedShortfallUsd: number;
  worstSimulatedUsd: number;
  /** Each event's mean P&L in the bad paths, most damaging first. */
  contributions: { eventId: string; inBadWeeksUsd: number }[];
  /** Below 1 when the correlation matrix had to be pulled toward independence to be usable. */
  correlationScaled: number;
}

export interface JointRisk {
  events: number;
  positions: number;
  simulations: number;
  seed: number;
  percentile: number;
  exact: {
    /** Null when an event cannot be priced: an expectation would need a probability nobody has. */
    expectedPnlUsd: number | null;
    worstCaseUsd: number;
    bestCaseUsd: number;
  };
  central: RiskNumbers;
  conservative: RiskNumbers;
  /** False when every pair is supported, so the two runs are the same run. */
  conservativeDiffers: boolean;
  fallbackRho: number;
  /** Added to every path: the largest loss of the events that cannot be simulated. */
  unpricedWorstLossUsd: number;
  flags: string[];
}

interface Table {
  eventId: string;
  pnl: number[];
  cuts: number[];
}

function simulate(
  tables: readonly Table[],
  matrix: readonly (readonly number[])[],
  offset: number,
  n: number,
  q: number,
  seed: number,
): RiskNumbers {
  const m = tables.length;
  // a correlation that is not a number would pass straight through the factorisation as NaN paths
  if (matrix.some((row) => row.some((x) => !(Number.isFinite(x) && Math.abs(x) <= 1))))
    throw new RangeError("a correlation between two events is not a number between −1 and 1");
  const { l, scaled } = cholesky(matrix);
  if (!Number.isFinite(scaled) || l.some((row) => row.some((x) => !Number.isFinite(x))))
    throw new RangeError("the correlation matrix could not be factorised");
  const normal = normalFrom(seededRandom(seed));
  const by = new Float64Array(n * m);
  const totals = new Float64Array(n);
  const e = new Array<number>(m).fill(0);
  for (let s = 0; s < n; s += 1) {
    for (let i = 0; i < m; i += 1) e[i] = normal();
    let total = offset;
    for (let i = 0; i < m; i += 1) {
      let z = 0;
      for (let j = 0; j <= i; j += 1) z += l[i][j] * e[j];
      const t = tables[i];
      let k = 0;
      while (k < t.cuts.length - 1 && z >= t.cuts[k]) k += 1;
      by[s * m + i] = t.pnl[k];
      total += t.pnl[k];
    }
    totals[s] = total;
  }
  const order = [...totals.keys()].sort((a, b) => totals[a] - totals[b] || a - b);
  const tail = order.slice(0, Math.max(Math.floor(n * q), 1));
  const mean = (xs: readonly number[]) =>
    xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0;
  return {
    expectedPnlUsd: r6(totals.reduce((a, x) => a + x, 0) / n),
    probabilityOfLoss: r4(totals.filter((x) => x < 0).length / n),
    badWeekUsd: r6(totals[tail.at(-1) ?? 0]),
    expectedShortfallUsd: r6(mean(tail.map((s) => totals[s]))),
    worstSimulatedUsd: r6(totals[order.at(0) ?? 0]),
    contributions: tables
      .map((t, i) => ({
        eventId: t.eventId,
        inBadWeeksUsd: r6(mean(tail.map((s) => by[s * m + i]))),
      }))
      .sort((a, b) => a.inBadWeeksUsd - b.inBadWeeksUsd || cmp(a.eventId, b.eventId)),
    correlationScaled: scaled,
  };
}

/**
 * @param positions the positions of one account type
 * @param events the events they are on
 * @param models each league's stored correlation model (`models-read.ts`)
 * @param o the policy's bad-week percentile (required), the seed, and floors for the number of paths and the fallback correlation
 * @throws when the percentile is outside (0, 0.5], the seed or the number of paths is not a whole number, or a correlation is not a number in −1 to 1
 */
export function jointRisk(
  positions: readonly IntelPosition[],
  events: readonly IntelEvent[],
  models: Models,
  o: RunOptions,
): JointRisk {
  const why = percentileProblem(o.percentile);
  if (why !== null) throw new RangeError(why);
  const asked = o.simulations ?? RISK_SIMULATIONS;
  if (!Number.isSafeInteger(asked) || asked > MAX_SIMULATIONS)
    throw new RangeError(
      `the number of simulated paths must be a whole number of at most ${String(MAX_SIMULATIONS)}`,
    );
  const n = Math.max(asked, MIN_SIMULATIONS);
  const q = o.percentile;
  const seed = o.seed ?? RISK_SEED;
  if (!Number.isSafeInteger(seed)) throw new RangeError("the seed must be a whole number");
  const dep = dependencyModel(positions, events, models, { fallbackRho: o.fallbackRho });
  const byId = new Map(events.map((e) => [e.eventId, e]));
  const priced = dep.groups.filter((g) => g.priced).sort((a, b) => cmp(a.eventId, b.eventId));
  const used = priced.flatMap((g) => {
    const e = byId.get(g.eventId);
    return e?.probabilities ? [{ g, e, probabilities: e.probabilities }] : [];
  });
  const tables: Table[] = used.map(({ g, probabilities }) => {
    let cum = 0;
    return {
      eventId: g.eventId,
      pnl: g.byOutcome.map((x) => x.pnlUsd),
      cuts: probabilities.map((p, k) => {
        cum += p;
        return k === probabilities.length - 1 ? Infinity : inverseNormal(Math.min(cum, 1));
      }),
    };
  });
  const offset = -dep.groups.filter((g) => !g.priced).reduce((a, g) => a + g.worstLossUsd, 0);
  const meta = (e: IntelEvent) => ({
    gameId: e.eventId,
    home: e.home,
    away: e.away,
    week: e.week,
    league: e.league,
  });
  const stored = storedOnly(models);
  const centralMatrix = used.map((a, i) =>
    used.map((b, j) => (i === j ? 1 : leagueHomeRho(stored, meta(a.e), meta(b.e)))),
  );
  const conservativeMatrix = used.map((a, i) =>
    used.map((b, j) => {
      if (i === j) return 1;
      const d = pairDependence(a.e, b.e, models);
      return d.supported ? d.rho : dep.fallbackRho * a.g.direction * b.g.direction;
    }),
  );
  const differs = dep.uncertainty.unsupportedPairs > 0;
  const central = simulate(tables, centralMatrix, offset, n, q, seed);
  const conservative = differs ? simulate(tables, conservativeMatrix, offset, n, q, seed) : central;
  const sum = (f: (g: (typeof dep.groups)[number]) => number) =>
    r6(dep.groups.reduce((a, g) => a + f(g), 0));
  return {
    events: dep.groups.length,
    positions: positions.length,
    simulations: n,
    seed,
    percentile: q,
    exact: {
      expectedPnlUsd: dep.groups.every((g) => g.expectedPnlUsd !== null)
        ? sum((g) => g.expectedPnlUsd ?? 0)
        : null,
      worstCaseUsd: sum((g) => g.lockedPnlUsd),
      bestCaseUsd: sum((g) =>
        g.byOutcome.length > 0 ? Math.max(...g.byOutcome.map((x) => x.pnlUsd)) : -g.costUsd,
      ),
    },
    central,
    conservative,
    conservativeDiffers: differs,
    fallbackRho: dep.fallbackRho,
    unpricedWorstLossUsd: r6(-offset),
    flags: [
      ...dep.uncertainty.flags,
      ...(conservative.correlationScaled < 1 || central.correlationScaled < 1
        ? [
            "The correlation matrix was not usable as given and was pulled toward independence; the tail figures understate dependence by that much.",
          ]
        : []),
    ],
  };
}

/** The bad-week loss to hold against a budget: the worse of the two runs, as a positive number. */
export const badWeekLossUsd = (r: JointRisk): number =>
  r6(Math.max(-Math.min(r.central.badWeekUsd, r.conservative.badWeekUsd), 0));

export interface RiskSummary {
  positions: number;
  costUsd: number;
  /** Expected P&L at market probabilities (no edge assumed); null when an event has none. */
  expectedPnlAtMarketUsd: number | null;
  worstCaseUsd: number;
  badWeekCentralUsd: number;
  badWeekConservativeUsd: number;
  expectedShortfallConservativeUsd: number;
  probabilityOfLoss: number;
}

/** A portfolio's risk in the few figures the comparisons use. */
export function summaryOf(positions: readonly IntelPosition[], r: JointRisk): RiskSummary {
  return {
    positions: positions.length,
    costUsd: r2(positions.reduce((a, p) => a + p.costUsd, 0)),
    expectedPnlAtMarketUsd: r.exact.expectedPnlUsd === null ? null : r2(r.exact.expectedPnlUsd),
    worstCaseUsd: r2(r.exact.worstCaseUsd),
    badWeekCentralUsd: r2(r.central.badWeekUsd),
    badWeekConservativeUsd: r2(r.conservative.badWeekUsd),
    expectedShortfallConservativeUsd: r2(r.conservative.expectedShortfallUsd),
    probabilityOfLoss: r.conservative.probabilityOfLoss,
  };
}
