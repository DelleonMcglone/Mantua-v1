/**
 * Track C6 — a market-anchored likelihood-ratio harness, for research in
 * shadow only.
 *
 *   logit(p) = logit(p_market) + β · ℓ
 *
 * ℓ is a piece of evidence's log likelihood ratio for the home team (how
 * much likelier the evidence is if the home team wins than if it loses).
 * The market is the prior; β = 0 gives the market back, β = 1 trusts the
 * evidence as stated. β is fitted by penalized log loss (a ridge toward
 * 0, so thin data leaves the market alone) on earlier blocks only and
 * scored on the next block: expanding-window, chronological, never a
 * random split.
 *
 * Out of sample it reports the log loss against the market, with a 95%
 * interval that resamples whole clusters (weeks). It never yields a
 * production probability or a verdict: an experiment that uses it must be
 * registered (docs/experiments/registry.json) and decided under its own
 * pre-registration. Vault seasons are refused. No decision path may import
 * this file (score-isolation.test.ts). Pure.
 */

import { clusterBootstrapMeanCi } from "../calibration/cluster-bootstrap.ts";
import { lossLog } from "../calibration/scores.ts";
import { isVaultSeason } from "../vault/seasons.ts";

export const LR_HARNESS_SEED = 20261216;
const EPS = 1e-6;
const clip = (p: number) => Math.min(1 - EPS, Math.max(EPS, p));
const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export interface LrRow {
  gameId: string;
  season: number;
  /** Ordering block (e.g. season × 100 + week); rows of one block are scored together. */
  block: number;
  /** Resampling cluster, e.g. the season-week. */
  cluster: string;
  pMarket: number;
  /** The evidence's log likelihood ratio for the home team. */
  logLr: number;
  y: 0 | 1;
}

/** p for one row at a given β. */
export const anchored = (pMarket: number, logLr: number, beta: number): number =>
  sigmoid(logit(pMarket) + beta * logLr);

/**
 * β minimizing mean log loss + ridge · β² (Newton on a convex objective).
 * @param ridge penalty toward β = 0 (the market)
 */
export function fitBeta(rows: readonly LrRow[], ridge = 1): number {
  if (rows.length === 0) return 0;
  let beta = 0;
  for (let it = 0; it < 50; it += 1) {
    let g = 2 * ridge * beta * rows.length;
    let h = 2 * ridge * rows.length;
    for (const r of rows) {
      const p = anchored(r.pMarket, r.logLr, beta);
      g += (p - r.y) * r.logLr;
      h += p * (1 - p) * r.logLr * r.logLr;
    }
    if (h <= 0) break;
    const step = g / h;
    beta -= step;
    if (Math.abs(step) < 1e-10) break;
  }
  return beta;
}

export interface LrFold {
  block: number;
  trainRows: number;
  testRows: number;
  beta: number;
}

export interface LrResult {
  status: "shadow";
  folds: LrFold[];
  scored: number;
  /** Mean log loss out of sample, model and market, on the same rows. */
  logLoss: { model: number; market: number } | null;
  /** Mean of (model − market) log loss per row; negative favours the evidence. */
  difference: { mean: number; lo: number; hi: number; clusters: number } | null;
  predictions: { gameId: string; block: number; p: number; pMarket: number; y: 0 | 1 }[];
}

/**
 * @param rows every row, any order; none from a vault season
 * @param o the blocks needed before the first test block, the ridge and the seed
 * @throws when a row is from a vault season
 */
export function runLrHarness(
  rows: readonly LrRow[],
  o: { minTrainBlocks?: number; ridge?: number; seed?: number; resamples?: number } = {},
): LrResult {
  const vault = rows.find((r) => isVaultSeason(r.season));
  if (vault) throw new Error(`the harness never reads a vault season (${String(vault.season)})`);
  const blocks = [...new Set(rows.map((r) => r.block))].sort((a, b) => a - b);
  const minTrain = o.minTrainBlocks ?? 4;
  const folds: LrFold[] = [];
  const predictions: LrResult["predictions"] = [];
  for (let k = minTrain; k < blocks.length; k += 1) {
    const train = rows.filter((r) => r.block < blocks[k]);
    const test = rows.filter((r) => r.block === blocks[k]);
    const beta = fitBeta(train, o.ridge ?? 1);
    folds.push({ block: blocks[k], trainRows: train.length, testRows: test.length, beta });
    for (const r of test) {
      predictions.push({
        gameId: r.gameId,
        block: r.block,
        p: anchored(r.pMarket, r.logLr, beta),
        pMarket: r.pMarket,
        y: r.y,
      });
    }
  }
  const byId = new Map(rows.map((r) => [`${r.gameId}|${String(r.block)}`, r.cluster]));
  const diffs = predictions.map((q) => lossLog(clip(q.p), q.y) - lossLog(clip(q.pMarket), q.y));
  const clusters = predictions.map((q) => byId.get(`${q.gameId}|${String(q.block)}`) ?? q.gameId);
  const ci = diffs.length
    ? clusterBootstrapMeanCi(diffs, clusters, {
        seed: o.seed ?? LR_HARNESS_SEED,
        ...(o.resamples === undefined ? {} : { resamples: o.resamples }),
      })
    : null;
  const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return {
    status: "shadow",
    folds,
    scored: predictions.length,
    logLoss: predictions.length
      ? {
          model: mean(predictions.map((q) => lossLog(clip(q.p), q.y))),
          market: mean(predictions.map((q) => lossLog(clip(q.pMarket), q.y))),
        }
      : null,
    difference: ci
      ? { mean: ci.mean, lo: ci.lo, hi: ci.hi, clusters: new Set(clusters).size }
      : null,
    predictions,
  };
}
