/**
 * Task 009 — which factors each model has an input for (the "missing
 * input" rule needs it) and how each model's own columns map to the
 * shared vocabulary. A model's intercept is "home field" only where the
 * model documents it as its constant home edge (the Elo baseline and its
 * specialists); elsewhere it is "other". Pure data.
 */

import type { Factor } from "../vocabulary.ts";

const S: Factor = "team strength";
const H: Factor = "home field";

export const MODEL_INPUTS: Readonly<Record<string, readonly Factor[]>> = {
  elo: [S, H],
  qb: [S, H, "QB availability"],
  injury: [S, H, "injuries (non-QB)"],
  rest: [S, H, "rest and travel"],
  home: [S, H],
  v_adjustments: [S, H, "QB availability"],
  "margin-rating": [S, H, "other"],
  efficiency: ["efficiency", H, "other"],
  "team-stats-logistic": ["efficiency", H, "other"],
  v_current: [S, H, "recent form", "other"],
  v_fix_structural: [S, H, "recent form", "other"],
  v_fix_structural_platt: [S, H, "recent form", "other"],
  v_fix_structural_beta: [S, H, "recent form", "other"],
  v_fix_structural_isotonic: [S, H, "recent form", "other"],
};

export const inputsOf = (model: string): ReadonlySet<Factor> => new Set(MODEL_INPUTS[model] ?? []);

/** Model-specific columns (Task 005 independent models) → factor. */
export const INDEP_FACTOR: Readonly<Partial<Record<string, Factor>>> = {
  const: "other",
  home: H,
  dOff: "efficiency",
  dDef: "efficiency",
  dPrior: "efficiency",
  d_yppOff: "efficiency",
  d_yppDef: "efficiency",
  d_sackOff: "efficiency",
  d_sackDef: "efficiency",
  d_giveaways: "other",
  d_takeaways: "other",
  d_penalties: "other",
};

/** The Task 003 estimator's evidence factors → factor. */
export const ESTIMATOR_FACTOR: Readonly<Partial<Record<string, Factor>>> = {
  venue: H,
  "season record": S,
  "point differential": S,
  "recent form": "recent form",
  injuries: "injuries (non-QB)",
  "head-to-head": "other",
  "live score": "other",
};
