/**
 * Task 005 — does a model add information beyond the market?
 *
 * For each test season N, two logistic regressions are fitted on the
 * seasons from `first` to N − 1 (the model's own forecasts there are
 * walk-forward, so out of sample): A, outcome on the market's log-odds;
 * B, outcome on the market's log-odds plus the model's signal (its
 * log-odds, or a specialist's adjustment). Both predict season N; the
 * per-game log-loss difference B − A, pooled over the test seasons, gets a
 * seeded bootstrap interval. The signal's coefficient from the latest fold
 * is reported with a 95% interval from the inverse Fisher information.
 * Verdict, from the log-loss interval only: below 0 "adds information",
 * above 0 "harmful", else "no measurable value". Pure.
 */

import { predictLogit, ridgeLogistic } from "../adjust/ridge.ts";
import { logisticSe } from "../calibration/logistic.ts";
import { lossLog } from "../calibration/scores.ts";
import { bootstrapMeanCi, type MeanCi } from "../calibration/bootstrap.ts";
import { assertTrainable } from "../vault/seasons.ts";

export interface InfoRow {
  gameId: string;
  season: number;
  y: 0 | 1;
  /** Market home-win probability. */
  market: number;
  /** The model's log-odds, or a specialist's log-odds adjustment. */
  signal: number;
}

export type Verdict = "adds information" | "no measurable value" | "harmful";

export interface InfoResult {
  n: number;
  coefficient: MeanCi | null;
  deltaLogLoss: MeanCi | null;
  verdict: Verdict;
  small: boolean;
}

const clip = (p: number) => Math.min(1 - 1e-4, Math.max(1e-4, p));
const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
const ll = (z: number, y: 0 | 1) => lossLog(1 / (1 + Math.exp(-z)), y);

export const verdictOf = (d: MeanCi | null): Verdict =>
  !d
    ? "no measurable value"
    : d.hi < 0
      ? "adds information"
      : d.lo > 0
        ? "harmful"
        : "no measurable value";

export function infoBeyondMarket(
  rows: readonly InfoRow[],
  tests: readonly number[],
  first: number,
  seed: number,
): InfoResult {
  const diffs: number[] = [];
  let coefficient: MeanCi | null = null;
  for (const test of tests) {
    const train = rows.filter((r) => r.season >= first && r.season < test);
    assertTrainable(new Set(train.map((r) => r.season)), "infoBeyondMarket");
    const xa = train.map((r) => [1, logit(r.market)]);
    const xb = train.map((r) => [1, logit(r.market), r.signal]);
    const fa = ridgeLogistic(
      train.map((r, i) => ({ x: xa[i], y: r.y })),
      { lambda: 1e-6, unpenalized: [0, 1] },
    );
    const fb = ridgeLogistic(
      train.map((r, i) => ({ x: xb[i], y: r.y })),
      { lambda: 1e-6, unpenalized: [0, 1, 2] },
    );
    if (!fa || !fb) continue;
    const se = logisticSe(xb, fb.beta);
    const c = fb.beta[2];
    coefficient = se
      ? { mean: c, lo: c - 1.96 * se[2], hi: c + 1.96 * se[2] }
      : { mean: c, lo: Number.NaN, hi: Number.NaN };
    for (const r of rows.filter((x) => x.season === test)) {
      diffs.push(
        ll(predictLogit(fb.beta, [1, logit(r.market), r.signal]), r.y) -
          ll(predictLogit(fa.beta, [1, logit(r.market)]), r.y),
      );
    }
  }
  const deltaLogLoss = bootstrapMeanCi(diffs, { seed });
  return {
    n: diffs.length,
    coefficient,
    deltaLogLoss,
    verdict: verdictOf(deltaLogLoss),
    small: diffs.length < 30,
  };
}
