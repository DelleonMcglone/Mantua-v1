/**
 * Task 006 — the scoring rules: the only implementation of Brier score,
 * log loss, accuracy, skill scores, the base-rate forecaster and AUC in
 * the codebase. Every report and every harness imports them from here.
 *
 *   Brier      mean (p − y)²; 0 perfect, 0.25 for a coin flip.
 *   Log loss   −mean ln(probability given to what happened), with p
 *              clipped to [ε, 1 − ε], ε = 1e-6; clipped forecasts are
 *              counted (`logLossDetail`), never hidden.
 *   Skill      1 − score / reference score; > 0 beats the reference.
 *   AUC        share of (home win, home loss) pairs the forecast orders
 *              correctly, ties counting half (discrimination only).
 * Pure.
 */

export interface Pair {
  p: number;
  y: 0 | 1;
}

export const LOG_LOSS_EPS = 1e-6;
/** p held inside [ε, 1 − ε] for the log. */
export const clipP = (p: number): number => Math.min(1 - LOG_LOSS_EPS, Math.max(LOG_LOSS_EPS, p));

/** One game's Brier loss. */
export const lossBrier = (p: number, y: 0 | 1): number => (p - y) ** 2;
/** One game's log loss (clipped). */
export const lossLog = (p: number, y: 0 | 1): number =>
  -Math.log(y === 1 ? clipP(p) : 1 - clipP(p));

const mean = (xs: readonly number[]): number | null =>
  xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;

/** Mean Brier score; null with no games. */
export const brier = (pairs: readonly Pair[]): number | null =>
  mean(pairs.map((q) => lossBrier(q.p, q.y)));
/** Mean log loss (clipped); null with no games. */
export const logLoss = (pairs: readonly Pair[]): number | null =>
  mean(pairs.map((q) => lossLog(q.p, q.y)));

/** Log loss with the number of forecasts the clipping touched. */
export function logLossDetail(pairs: readonly Pair[]): { value: number | null; clipped: number } {
  return { value: logLoss(pairs), clipped: pairs.filter((q) => clipP(q.p) !== q.p).length };
}

/** Side above 0.5 won; exactly 0.5 is a miss. Secondary only. */
export const accuracy = (pairs: readonly Pair[]): number | null =>
  mean(pairs.map((q) => (q.p !== 0.5 && (q.p > 0.5 ? 1 : 0) === q.y ? 1 : 0)));

/** Share of games the favoured side won, coin flips (p = 0.5) left out. */
export function favouriteHitRate(pairs: readonly Pair[]): number | null {
  const picks = pairs.filter((q) => q.p !== 0.5);
  return picks.length ? picks.filter((q) => q.p > 0.5 === (q.y === 1)).length / picks.length : null;
}

/** 1 − score / reference; null when the reference is 0. */
export const skillScore = (score: number, reference: number): number | null =>
  reference === 0 ? null : 1 - score / reference;

/** Kept name for the Brier skill score against a reference forecaster. */
export const brierSkillScore = skillScore;

/** The base-rate forecaster: the historical home-win rate, forecast for every game. */
export const baseRate = (outcomes: readonly (0 | 1)[]): number | null => mean(outcomes);

export interface ScoreSet {
  n: number;
  brier: number | null;
  logLoss: number | null;
}

/** Brier and log loss together, with the game count. */
export const scoreSet = (pairs: readonly Pair[]): ScoreSet => ({
  n: pairs.length,
  brier: brier(pairs),
  logLoss: logLoss(pairs),
});

/** Mann–Whitney AUC with average ranks for ties; null without both outcomes. */
export function auc(pairs: readonly Pair[]): number | null {
  const pos = pairs.filter((q) => q.y === 1).length;
  const neg = pairs.length - pos;
  if (pos === 0 || neg === 0) return null;
  const sorted = [...pairs].sort((a, b) => a.p - b.p);
  let rankSum = 0;
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].p === sorted[i].p) j += 1;
    const avg = (i + j + 2) / 2;
    for (let k = i; k <= j; k += 1) if (sorted[k].y === 1) rankSum += avg;
    i = j + 1;
  }
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

export interface PairedGame {
  pModel: number;
  pMarket: number;
  y: 0 | 1;
}

export interface LossDiff {
  /** Model Brier − reference Brier for one game (negative: model better). */
  brier: number;
  logLoss: number;
}

/** Per-game loss differences, model minus reference. */
export const pairedLosses = (
  games: readonly { pModel: number; pMarket: number; y: 0 | 1 }[],
): LossDiff[] =>
  games.map((g) => ({
    brier: lossBrier(g.pModel, g.y) - lossBrier(g.pMarket, g.y),
    logLoss: lossLog(g.pModel, g.y) - lossLog(g.pMarket, g.y),
  }));
