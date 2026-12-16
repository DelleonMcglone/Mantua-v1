/**
 * Track B4 — uncertainty when games are not independent.
 *
 * `bootstrap.ts` resamples games one at a time, which is right only if each
 * game's value says nothing about another's. Games in the same week share
 * news, weather and the market's mood, and the markets of one game share
 * its result outright, so per-game resampling understates the spread (gate
 * 011 review, finding 5). Here the unit resampled is a cluster: a week, a
 * game, an event. Same seeded generator, same percentile interval, same
 * defaults, so a clustered interval differs from a per-game one only in
 * what it resamples.
 *
 * `clusteredDesignEffect` measures how much the clustering inflates the
 * variance of a mean (1 = no clustering), from the cluster-robust
 * (Liang–Zeger) variance against the independent one; `power-cluster.ts`
 * uses it to grow a sample-size target.
 *
 * New file on purpose: bootstrap.ts and random.ts are inside the frozen
 * model families' import closure and are not edited (frozen-versions.test).
 * Pure.
 */
import { DEFAULT_RESAMPLES, DEFAULT_SEED, type CiOptions, type MeanCi } from "./bootstrap.ts";
import { seededRandom } from "./random.ts";

const pick = (sorted: readonly number[], q: number) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))];

/** Indexes of each cluster, in first-seen order. */
export function groupIndexes(clusterOf: readonly string[]): number[][] {
  const byKey = new Map<string, number[]>();
  clusterOf.forEach((k, i) => {
    const g = byKey.get(k);
    if (g) g.push(i);
    else byKey.set(k, [i]);
  });
  return [...byKey.values()];
}

/**
 * Percentile intervals of several statistics, resampling whole clusters
 * with replacement. Each resample's index list is the concatenation of the
 * drawn clusters' indexes, so any statistic written for `bootstrapStatsCi`
 * works unchanged.
 * @param clusterOf the cluster key of each observation (a week, a game id)
 */
export function clusterBootstrapStatsCi(
  clusterOf: readonly string[],
  stats: (idx: number[]) => readonly (number | null)[],
  opts: CiOptions = {},
): ({ lo: number; hi: number } | null)[] {
  if (clusterOf.length === 0) return [];
  const groups = groupIndexes(clusterOf);
  const c = groups.length;
  const rnd = seededRandom(opts.seed ?? DEFAULT_SEED);
  const resamples = opts.resamples ?? DEFAULT_RESAMPLES;
  const values: number[][] = [];
  for (let r = 0; r < resamples; r += 1) {
    const idx: number[] = [];
    for (let k = 0; k < c; k += 1) idx.push(...groups[Math.floor(rnd() * c)]);
    stats(idx).forEach((v, k) => {
      values[k] ??= [];
      if (v !== null && Number.isFinite(v)) values[k].push(v);
    });
  }
  const alpha = (1 - (opts.level ?? 0.95)) / 2;
  return values.map((vs) => {
    if (vs.length < (opts.minValid ?? resamples / 2)) return null;
    vs.sort((a, b) => a - b);
    return { lo: pick(vs, alpha), hi: pick(vs, 1 - alpha) };
  });
}

/** The mean of per-observation values with a cluster-resampled interval. */
export function clusterBootstrapMeanCi(
  xs: readonly number[],
  clusterOf: readonly string[],
  opts: CiOptions = {},
): MeanCi | null {
  if (xs.length === 0) return null;
  if (xs.length !== clusterOf.length) throw new Error("one cluster key per value");
  const mean = (idx: number[]) => idx.reduce((s, i) => s + xs[i], 0) / idx.length;
  const ci = clusterBootstrapStatsCi(clusterOf, (idx) => [mean(idx)], opts)[0];
  if (!ci) return null;
  return { mean: xs.reduce((s, x) => s + x, 0) / xs.length, ...ci };
}

export interface DesignEffect {
  n: number;
  clusters: number;
  /** Variance of the mean assuming independence: s² / n. */
  iidVariance: number;
  /** Cluster-robust variance of the mean, with the C / (C − 1) correction. */
  clusteredVariance: number;
  /** clusteredVariance / iidVariance; 1 means clustering costs nothing. */
  deff: number;
  /** n / deff: how many independent observations the sample is worth. */
  effectiveN: number;
}

/**
 * @returns the design effect of clustering on a mean, or null when it
 *   cannot be estimated (fewer than two clusters or no variance)
 */
export function clusteredDesignEffect(
  xs: readonly number[],
  clusterOf: readonly string[],
): DesignEffect | null {
  const n = xs.length;
  if (n !== clusterOf.length) throw new Error("one cluster key per value");
  const groups = groupIndexes(clusterOf);
  const c = groups.length;
  if (n < 2 || c < 2) return null;
  const mean = xs.reduce((s, x) => s + x, 0) / n;
  const s2 = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1);
  if (s2 === 0) return null;
  const iidVariance = s2 / n;
  let between = 0;
  for (const g of groups) {
    const resid = g.reduce((s, i) => s + (xs[i] - mean), 0);
    between += resid * resid;
  }
  const clusteredVariance = (between / (n * n)) * (c / (c - 1));
  const deff = clusteredVariance / iidVariance;
  return { n, clusters: c, iidVariance, clusteredVariance, deff, effectiveN: n / deff };
}
