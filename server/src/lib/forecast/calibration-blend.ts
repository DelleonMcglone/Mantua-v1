/**
 * Task 082 — Phase 2 of the calibration brief: the log-odds shrinkage
 * candidate, offline.
 *
 *   logit(p_calibrated) = logit(p_market) + w · (logit(p_independent) − logit(p_market))
 *
 * w = 0 reproduces the market, w = 1 the independent model. Inputs are
 * clipped to EPS before the logit. The weight is never hardcoded as
 * optimal: `candidateGrid` scores every candidate on a chronological
 * train/test split against both baselines, and the recommendation comes
 * from the held-out score or defaults to the market. Pure.
 */

export const EPS = 1e-4;
export const CALIBRATION_WEIGHTS = [0, 0.1, 0.2, 0.3, 0.5, 1] as const;
export const CALIBRATION_METHOD = "logit-shrinkage";

export const clipProb = (p: number, eps = EPS): number => Math.min(1 - eps, Math.max(eps, p));
export const logit = (p: number): number => Math.log(p / (1 - p));
export const inverseLogit = (x: number): number => 1 / (1 + Math.exp(-x));

/** The blend on probabilities in [0, 1]. */
export function blendLogOdds(pIndependent: number, pMarket: number, w: number): number {
  const li = logit(clipProb(pIndependent));
  const lm = logit(clipProb(pMarket));
  return inverseLogit(lm + w * (li - lm));
}

/** The blend on bps, rounded; null when either side is missing. */
export function blendBps(
  independentBps: number,
  marketBps: number | null,
  w: number,
): number | null {
  if (marketBps === null) return null;
  return Math.round(blendLogOdds(independentBps / 10_000, marketBps / 10_000, w) * 10_000);
}

export function calibrationVersion(w: number): string {
  return `${CALIBRATION_METHOD}-w${String(w)}`;
}

export interface BlendPair {
  /** Sort key for the chronological split (unix ms). */
  at: number;
  pIndependent: number;
  pMarket: number;
  y: 0 | 1;
}

export interface BlendScore {
  n: number;
  brier: number | null;
  logLoss: number | null;
}

export function scoreBlend(pairs: readonly BlendPair[], w: number): BlendScore {
  if (pairs.length === 0) return { n: 0, brier: null, logLoss: null };
  let brier = 0;
  let ll = 0;
  for (const p of pairs) {
    const q = clipProb(blendLogOdds(p.pIndependent, p.pMarket, w));
    brier += (q - p.y) ** 2;
    ll -= p.y === 1 ? Math.log(q) : Math.log(1 - q);
  }
  return { n: pairs.length, brier: brier / pairs.length, logLoss: ll / pairs.length };
}

export interface CandidateRow {
  w: number;
  train: BlendScore;
  test: BlendScore;
  all: BlendScore;
}

export interface CandidateGrid {
  rows: CandidateRow[];
  /** Where the chronological split falls (first test pair), unix ms. */
  splitAt: number | null;
  nTrain: number;
  nTest: number;
  /** The weight with the best held-out Brier, or 0 (market) when nothing beats it or the test set is too small. */
  recommendedW: number;
  recommendationNote: string;
}

export const MIN_TEST_PAIRS = 30;

/**
 * Chronological split at `trainShare` of the pairs (sorted by `at`), every
 * candidate weight scored on both halves. The recommendation is the
 * weight with the lowest held-out Brier only when the test half holds at
 * least MIN_TEST_PAIRS and that weight beats the market (w = 0) there;
 * otherwise the market.
 */
export function candidateGrid(
  input: readonly BlendPair[],
  trainShare = 0.5,
  weights: readonly number[] = CALIBRATION_WEIGHTS,
): CandidateGrid {
  const pairs = [...input].sort((a, b) => a.at - b.at);
  const cut = Math.floor(pairs.length * trainShare);
  const train = pairs.slice(0, cut);
  const test = pairs.slice(cut);
  const rows = weights.map((w) => ({
    w,
    train: scoreBlend(train, w),
    test: scoreBlend(test, w),
    all: scoreBlend(pairs, w),
  }));
  const market = rows.find((r) => r.w === 0)?.test.brier ?? null;
  let recommendedW = 0;
  let note = "market (w = 0): ";
  if (test.length < MIN_TEST_PAIRS) {
    note += `test set has ${String(test.length)} pairs, fewer than ${String(MIN_TEST_PAIRS)} — no weight can be justified yet`;
  } else {
    const best = rows
      .filter((r) => r.test.brier !== null)
      .reduce((a, r) => ((r.test.brier as number) < (a.test.brier as number) ? r : a));
    if (market !== null && best.w !== 0 && (best.test.brier as number) < market) {
      recommendedW = best.w;
      note = `w = ${String(best.w)}: held-out Brier ${(best.test.brier as number).toFixed(4)} vs market ${market.toFixed(4)} on ${String(test.length)} pairs`;
    } else {
      note += `no candidate beat the market's held-out Brier${market === null ? "" : ` (${market.toFixed(4)})`} on ${String(test.length)} pairs`;
    }
  }
  return {
    rows,
    splitAt: test[0]?.at ?? null,
    nTrain: train.length,
    nTest: test.length,
    recommendedW,
    recommendationNote: note,
  };
}
