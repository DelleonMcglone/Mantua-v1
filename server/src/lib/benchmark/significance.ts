/**
 * Task 002 (D-153) — is the difference real?
 *
 * Per-game loss differences (model − market) go through a seeded bootstrap
 * (resample games with replacement, percentile interval) and the
 * Diebold–Mariano test at lag 0 — which, for independent games, is the
 * paired t-test on the differences with a normal reference. Assumptions:
 * games are exchangeable and their loss differences independent; no
 * serial correlation is modelled, which is why the lag is 0. The verdict is
 * read from the bootstrap interval on the Brier difference and from nothing
 * else. Pure and deterministic for a seed.
 */

import type { LossDiff } from "./metrics.ts";

export const DEFAULT_SEED = 20261116;
export const DEFAULT_RESAMPLES = 2000;

/**
 * Mulberry32: a 32-bit generator in exact integer arithmetic (`Math.imul`,
 * unsigned shifts), uniform on [0, 1). Task 004 replaced the earlier LCG,
 * whose `s * 1103515245` overflowed 2^53 in floating point, drifted off the
 * integer sequence after one step and fell into short cycles (11,460
 * distinct values in 200,000 draws), which made every bootstrap interval
 * from Tasks 002–003 too narrow and lopsided.
 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MeanCi {
  mean: number;
  lo: number;
  hi: number;
}

const mean = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

export function bootstrapMeanCi(
  xs: readonly number[],
  opts: { resamples?: number; seed?: number; level?: number } = {},
): MeanCi | null {
  if (xs.length === 0) return null;
  const n = xs.length;
  const rnd = seededRandom(opts.seed ?? DEFAULT_SEED);
  const resamples = opts.resamples ?? DEFAULT_RESAMPLES;
  const means: number[] = [];
  for (let r = 0; r < resamples; r += 1) {
    let s = 0;
    for (let i = 0; i < n; i += 1) s += xs[Math.floor(rnd() * n)];
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  const alpha = (1 - (opts.level ?? 0.95)) / 2;
  const at = (q: number) => means[Math.min(resamples - 1, Math.max(0, Math.floor(q * resamples)))];
  return { mean: mean(xs), lo: at(alpha), hi: at(1 - alpha) };
}

export interface DmTest {
  statistic: number;
  pValue: number;
  n: number;
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

/** Diebold–Mariano at lag 0: mean difference over its standard error, two-sided normal p. */
export function dieboldMariano(diffs: readonly number[]): DmTest | null {
  const n = diffs.length;
  if (n < 2) return null;
  const m = mean(diffs);
  const variance = diffs.reduce((s, d) => s + (d - m) ** 2, 0) / (n - 1);
  if (variance === 0) return null;
  const statistic = m / Math.sqrt(variance / n);
  return { statistic, pValue: 2 * (1 - normalCdf(Math.abs(statistic))), n };
}

export type Verdict =
  | "beats market"
  | "worse than market"
  | "indistinguishable from market"
  | "no verdict (no interval)";

export function verdictFrom(ci: { lo: number; hi: number } | null): Verdict {
  if (!ci) return "no verdict (no interval)";
  if (ci.hi < 0) return "beats market";
  if (ci.lo > 0) return "worse than market";
  return "indistinguishable from market";
}

export interface SignificanceSide {
  mean: number | null;
  ci95: MeanCi | null;
  dm: DmTest | null;
}

export interface Significance {
  brier: SignificanceSide;
  logLoss: SignificanceSide;
  verdict: Verdict;
  seed: number;
  resamples: number;
}

export function significance(
  diffs: readonly LossDiff[],
  seed = DEFAULT_SEED,
  resamples = DEFAULT_RESAMPLES,
): Significance {
  const side = (xs: number[]): SignificanceSide => ({
    mean: xs.length ? mean(xs) : null,
    ci95: bootstrapMeanCi(xs, { seed, resamples }),
    dm: dieboldMariano(xs),
  });
  const b = side(diffs.map((d) => d.brier));
  return {
    brier: b,
    logLoss: side(diffs.map((d) => d.logLoss)),
    verdict: verdictFrom(b.ci95),
    seed,
    resamples,
  };
}
