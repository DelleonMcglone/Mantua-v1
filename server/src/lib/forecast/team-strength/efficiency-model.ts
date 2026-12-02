/**
 * Task 085 — Candidate 2: the opponent-adjusted efficiency model.
 *
 * Expected home margin = β · x + h, where x is the matchup difference in
 * adjusted offence, adjusted defence (allowed, sign flipped so higher is
 * better) and prior rating (in points / 25 so the scale matches EPA
 * roughly), and h is the home term (0 on a neutral site). β and h are fit
 * by ridge least squares on TRAINING games only; the margin → win
 * probability mapping is a logistic in margin / σ with σ fit on the same
 * training games by minimum log loss. Sparse early-season efficiency is
 * already shrunk inside the snapshot; a team with no games falls back to
 * its prior alone, and a team with no prior to zero, with the fallback
 * named in the output. Deterministic; no market input anywhere.
 */

import { lossLog } from "../../calibration/scores.ts";
import type { TeamStrengthSnapshot } from "./snapshot.ts";

export const MODEL_VERSION = "efficiency-ridge-2026-11-03.1";
const RATING_SCALE = 25; // rating points per "EPA-ish" unit

export interface MatchupFeatures {
  dOff: number;
  dDef: number;
  dPrior: number;
  home: number;
  fallbacks: string[];
}

export function matchupFeatures(
  home: TeamStrengthSnapshot,
  away: TeamStrengthSnapshot,
  neutral: boolean,
  ablate: { prior?: boolean; home?: boolean; efficiency?: boolean; opponentAdjust?: boolean } = {},
): MatchupFeatures {
  const fallbacks: string[] = [];
  const off = (s: TeamStrengthSnapshot) =>
    ablate.efficiency
      ? 0
      : ((ablate.opponentAdjust ? s.rawOffEpa : s.adjOffEpa) ??
        (fallbacks.push(`${s.teamId}:no_offence`), 0));
  const def = (s: TeamStrengthSnapshot) =>
    ablate.efficiency
      ? 0
      : ((ablate.opponentAdjust ? s.rawDefEpa : s.adjDefEpa) ??
        (fallbacks.push(`${s.teamId}:no_defence`), 0));
  const prior = (s: TeamStrengthSnapshot) =>
    ablate.prior
      ? 0
      : s.priorRating === null
        ? (fallbacks.push(`${s.teamId}:no_prior`), 0)
        : (s.priorRating - 1500) / RATING_SCALE;
  return {
    dOff: off(home) - off(away),
    dDef: def(away) - def(home),
    dPrior: prior(home) - prior(away),
    home: ablate.home || neutral ? 0 : 1,
    fallbacks,
  };
}

export interface EfficiencyFit {
  modelVersion: string;
  beta: { off: number; def: number; prior: number; home: number };
  sigma: number;
  trainGames: number;
  lambda: number;
}

/** Solve a 4×4 ridge system by Gaussian elimination (deterministic). */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c += 1) {
    let p = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const pivot = M[c][c];
    if (Math.abs(pivot) < 1e-12) continue;
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = M[r][c] / pivot;
      for (let k = c; k <= n; k += 1) M[r][k] = M[r][k] - f * M[c][k];
    }
  }
  return M.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}

export interface TrainingGame {
  x: MatchupFeatures;
  margin: number;
  homeWon: 0 | 1;
}

export function fitEfficiency(train: readonly TrainingGame[], lambda = 1): EfficiencyFit {
  const X = train.map((g) => [g.x.dOff, g.x.dDef, g.x.dPrior, g.x.home]);
  const y = train.map((g) => g.margin);
  const A: number[][] = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => (i === j ? lambda : 0)),
  );
  const b = [0, 0, 0, 0];
  for (let r = 0; r < X.length; r += 1) {
    const row = X[r];
    for (let i = 0; i < 4; i += 1) {
      b[i] = b[i] + row[i] * y[r];
      for (let j = 0; j < 4; j += 1) A[i][j] = A[i][j] + row[i] * row[j];
    }
  }
  const [off, def, prior, home] = solve(A, b) as [number, number, number, number];
  const beta = { off, def, prior, home };
  // σ by grid on training log loss.
  let best = { sigma: 13.5, ll: Number.POSITIVE_INFINITY };
  for (let s = 6; s <= 24; s += 0.5) {
    let ll = 0;
    for (const g of train) {
      ll += lossLog(clip(marginToProb(expectedMargin(beta, g.x), s)), g.homeWon);
    }
    if (ll < best.ll) best = { sigma: s, ll };
  }
  return { modelVersion: MODEL_VERSION, beta, sigma: best.sigma, trainGames: train.length, lambda };
}

export const expectedMargin = (b: EfficiencyFit["beta"], x: MatchupFeatures): number =>
  b.off * x.dOff + b.def * x.dDef + b.prior * x.dPrior + b.home * x.home;

/** Logistic in margin / σ (σ in points): 0 margin → 50%. */
export const marginToProb = (margin: number, sigma: number): number =>
  1 / (1 + Math.exp(-margin / sigma));
const clip = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));

export function predictHomeBps(fit: EfficiencyFit, x: MatchupFeatures): number {
  return Math.round(marginToProb(expectedMargin(fit.beta, x), fit.sigma) * 10_000);
}
