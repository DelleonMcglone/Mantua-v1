/**
 * Task 008 — the synthesis engine's shared shapes: one game's inputs (the
 * market and each candidate's out-of-sample forecast), fitted weights, the
 * inclusion gate, a registered synthesis version and the per-game output.
 * Types only.
 */

import type { Uncertainty } from "../uncertainty/types.ts";

/** One candidate's forecast for one game at one decision time. */
export interface CandidateForecast {
  /** Home-win probability. */
  p: number;
  /** Adjusting specialists only: the log-odds the specialist adds to the Elo baseline. */
  adjustment?: number;
  /** Adjusting specialists only: true when the specialist has nothing to say on this game. */
  silent?: boolean;
  /** Unix ms the forecast is good as of; a forecast newer than the request is refused. */
  asOf?: number;
  /** The latest season this candidate was fitted or selected on, when it differs from the row's. */
  trainedThrough?: number;
}

/** One game: the market, the outcome and every candidate's out-of-sample forecast. */
export interface SynthRow {
  gameId: string;
  season: number;
  seasonType: "REG" | "POST";
  kickoffMs: number;
  /** 1 home won, 0 away won, null not final or tied. */
  y: 0 | 1 | null;
  /** Market home-win probability, or null when there is none. */
  market: number | null;
  /** model → forecast; a model may have none for this game. */
  forecasts: Readonly<Partial<Record<string, CandidateForecast>>>;
  /** The latest season the candidates were fitted on for this game (must be before `season`). */
  trainedThrough: number;
}

/** logit p = a + b · logit p_market + Σ w_i · t_i. */
export interface Weights {
  a: number;
  b: number;
  w: Readonly<Record<string, number>>;
}

export interface Exclusion {
  model: string;
  reason: string;
}

/** Who may carry weight, and why every other candidate may not. */
export interface Gate {
  /** The Task 007 report the verdicts were read from. */
  reportId: string;
  decision: string;
  eligible: string[];
  excluded: Exclusion[];
}

export type MethodName =
  | "market only"
  | "recalibrated market"
  | "equal weights"
  | "unregularized stacking"
  | "shrunk stacking";

/** One registered synthesis version: everything needed to reproduce its output. */
export interface SynthesisVersion {
  id: string;
  decision: string;
  method: MethodName;
  /** Ridge penalty as a label ("30", "∞"); null for methods without one. */
  lambda: string | null;
  weights: Weights;
  /** Bootstrap refits of the weights (empty when no model is eligible). */
  samples: Weights[];
  gate: Gate;
  training: { seasons: number[]; rows: number; market: string };
  seed: number;
  resamples: number;
}

export interface Contribution {
  model: string;
  weight: number;
  /** The model's term t_i on this game. */
  term: number;
  /** weight × term, in log-odds. */
  contribution: number;
  note: string | null;
}

export interface Disagreement {
  n: number;
  /** Standard deviation of the eligible models' probabilities. */
  sd: number;
  range: number;
}

export interface SynthesisOutput {
  gameId: string;
  asOf: number;
  version: string;
  decision: string;
  market: number | null;
  marketAsOf: number | null;
  /** Synthesized home-win probability; null without a market. */
  p: number | null;
  /** 95% bootstrap interval of p (Task 015's module, estimation only). */
  interval: [number, number] | null;
  /** Task 015's uncertainty object; null without a probability. */
  uncertainty: Uncertainty | null;
  /** p − market. */
  edge: number | null;
  contributions: Contribution[];
  excluded: Exclusion[];
  disagreement: Disagreement | null;
  /** True only when the interval excludes the market probability. */
  evidence: boolean;
  note: string;
}
