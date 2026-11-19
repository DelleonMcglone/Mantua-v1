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
 * else. The bootstrap, generator and normal CDF are the shared ones in
 * lib/calibration (Task 006). Pure and deterministic for a seed.
 */

import {
  bootstrapMeanCi,
  DEFAULT_RESAMPLES,
  DEFAULT_SEED,
  type MeanCi,
} from "../calibration/bootstrap.ts";
import type { LossDiff } from "../calibration/scores.ts";
import { normalCdf } from "../calibration/spiegelhalter.ts";

export { DEFAULT_RESAMPLES, DEFAULT_SEED } from "../calibration/bootstrap.ts";
const mean = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

export interface DmTest {
  statistic: number;
  pValue: number;
  n: number;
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
