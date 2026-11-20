/**
 * Task 008 — each candidate's term t_i in the synthesis.
 *   independent models, the Elo baseline, estimator versions:
 *     t = logit p_model − logit p_market
 *   adjusting specialists (qb, injury, rest, home):
 *     t = the specialist's own log-odds adjustment to the Elo baseline when
 *     it speaks, exactly 0 when it is silent ("nothing to say") — its
 *     baseline is the Elo model, which has its own term, so the gap to the
 *     market would count Elo twice.
 * A missing forecast has no term (null) and contributes 0. Probabilities
 * are clipped to [0.001, 0.999] before log-odds. Pure.
 */

import { SPECIALISTS } from "../models/specialists.ts";
import type { CandidateForecast } from "./types.ts";

export const P_CLIP = 0.001;

/** Log-odds of p, clipped to [P_CLIP, 1 − P_CLIP]. */
export const toLogit = (p: number): number => {
  const c = Math.min(1 - P_CLIP, Math.max(P_CLIP, p));
  return Math.log(c / (1 - c));
};

export const ADJUSTING_SPECIALISTS: ReadonlySet<string> = new Set(Object.keys(SPECIALISTS));

export interface Term {
  model: string;
  /** null when the model has no forecast for the game. */
  value: number | null;
  note: string | null;
}

/**
 * @param model candidate name
 * @param f its forecast for the game, if any
 * @param market the market's home-win probability
 */
export function termOf(model: string, f: CandidateForecast | undefined, market: number): Term {
  if (!f) return { model, value: null, note: "no forecast for this game" };
  if (ADJUSTING_SPECIALISTS.has(model)) {
    if (f.silent) return { model, value: 0, note: "silent: nothing to say on this game" };
    if (f.adjustment === undefined)
      throw new Error(`specialist ${model} forecast has no adjustment`);
    return { model, value: f.adjustment, note: null };
  }
  return { model, value: toLogit(f.p) - toLogit(market), note: null };
}

/** @returns model → term, with missing forecasts as 0 (their term drops out) */
export function termsFor(
  models: readonly string[],
  forecasts: Readonly<Partial<Record<string, CandidateForecast>>>,
  market: number,
): Record<string, number> {
  return Object.fromEntries(models.map((m) => [m, termOf(m, forecasts[m], market).value ?? 0]));
}
