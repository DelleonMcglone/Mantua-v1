/**
 * Task 002 (D-153) — the scores, each a few lines so a reader can check
 * them by hand: Brier, log loss with the documented clipping, accuracy
 * (secondary), the Brier skill score against a reference, and the per-game
 * paired loss differences the significance tests run on. Pure.
 */

export interface Pair {
  p: number;
  y: 0 | 1;
}

/** Probabilities are clipped to [ε, 1 − ε] before the log; the ledger's ε (scoring.ts). */
export const LOG_LOSS_EPS = 1e-6;
const clip = (p: number): number => Math.min(1 - LOG_LOSS_EPS, Math.max(LOG_LOSS_EPS, p));

const mean = (xs: readonly number[]): number | null =>
  xs.length === 0 ? null : xs.reduce((s, x) => s + x, 0) / xs.length;

/** Mean squared error of the probability against the 0/1 outcome. */
export function brier(pairs: readonly Pair[]): number | null {
  return mean(pairs.map(({ p, y }) => (p - y) ** 2));
}

/** −mean log probability assigned to the outcome that happened. */
export function logLoss(pairs: readonly Pair[]): number | null {
  return mean(pairs.map(({ p, y }) => -Math.log(y === 1 ? clip(p) : 1 - clip(p))));
}

/** Share of games where the side above 0.5 won; exactly 0.5 is a miss. Secondary only. */
export function accuracy(pairs: readonly Pair[]): number | null {
  return mean(pairs.map(({ p, y }) => ((p > 0.5 ? 1 : 0) === y && p !== 0.5 ? 1 : 0)));
}

/** 1 − BS_model / BS_reference; positive means the model beats the reference. */
export function brierSkillScore(model: number, reference: number): number | null {
  return reference === 0 ? null : 1 - model / reference;
}

export interface PairedGame {
  pModel: number;
  pMarket: number;
  y: 0 | 1;
}

export interface LossDiff {
  /** Model Brier − market Brier for this game (negative: model better). */
  brier: number;
  logLoss: number;
}

/** Per-game loss differences, model minus market. */
export function pairedLosses(games: readonly PairedGame[]): LossDiff[] {
  return games.map((g) => {
    const lm = -Math.log(g.y === 1 ? clip(g.pModel) : 1 - clip(g.pModel));
    const lk = -Math.log(g.y === 1 ? clip(g.pMarket) : 1 - clip(g.pMarket));
    return { brier: (g.pModel - g.y) ** 2 - (g.pMarket - g.y) ** 2, logLoss: lm - lk };
  });
}
