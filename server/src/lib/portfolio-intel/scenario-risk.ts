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
 */

import { seededRandom } from "../calibration/random.ts";
import { leagueHomeRho } from "../exposure/correlation-model.ts";
import { cholesky, inverseNormal, normalFrom } from "../scenarios/gaussian.ts";
import { RISK_SEED, RISK_SIMULATIONS } from "../scenarios/slate-risk.ts";
import { dependencyModel, pairDependence, type Models } from "./dependency.ts";
import { r2, r4, type IntelEvent, type IntelPosition } from "./types.ts";

export interface RiskOptions {
  percentile?: number;
  simulations?: number;
  seed?: number;
  fallbackRho?: number;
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
  const { l, scaled } = cholesky(matrix);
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
    expectedPnlUsd: r2(totals.reduce((a, x) => a + x, 0) / n),
    probabilityOfLoss: r4(totals.filter((x) => x < 0).length / n),
    badWeekUsd: r2(totals[tail.at(-1) ?? 0]),
    expectedShortfallUsd: r2(mean(tail.map((s) => totals[s]))),
    worstSimulatedUsd: r2(totals[order.at(0) ?? 0]),
    contributions: tables
      .map((t, i) => ({
        eventId: t.eventId,
        inBadWeeksUsd: r2(mean(tail.map((s) => by[s * m + i]))),
      }))
      .sort((a, b) => a.inBadWeeksUsd - b.inBadWeeksUsd || a.eventId.localeCompare(b.eventId)),
    correlationScaled: scaled,
  };
}

/**
 * @param positions the positions of one account type
 * @param events the events they are on
 * @param models each league's fitted correlation model
 * @param o the bad-week percentile, the number of paths, the seed and the fallback correlation
 */
export function jointRisk(
  positions: readonly IntelPosition[],
  events: readonly IntelEvent[],
  models: Models = new Map(),
  o: RiskOptions = {},
): JointRisk {
  const n = o.simulations ?? RISK_SIMULATIONS;
  const q = o.percentile ?? 0.05;
  const seed = o.seed ?? RISK_SEED;
  const dep = dependencyModel(positions, events, models, { fallbackRho: o.fallbackRho });
  const byId = new Map(events.map((e) => [e.eventId, e]));
  const priced = dep.groups
    .filter((g) => g.priced)
    .sort((a, b) => a.eventId.localeCompare(b.eventId));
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
  const centralMatrix = used.map((a, i) =>
    used.map((b, j) => (i === j ? 1 : leagueHomeRho(models, meta(a.e), meta(b.e)))),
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
    r2(dep.groups.reduce((a, g) => a + f(g), 0));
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
    unpricedWorstLossUsd: r2(-offset),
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
  r2(Math.max(-Math.min(r.central.badWeekUsd, r.conservative.badWeekUsd), 0));
