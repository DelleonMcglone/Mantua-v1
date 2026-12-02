/**
 * Task 009 — the shared factor vocabulary. Every model input maps to one
 * of eight factors, so contributions can be compared across models. The
 * Task 004 feature columns are mapped here; each model's own columns are
 * mapped where its terms are built (see docs/architecture.md for the full
 * table). An unmapped column throws: nothing is guessed. Pure.
 */

export const FACTORS = [
  "team strength",
  "QB availability",
  "injuries (non-QB)",
  "rest and travel",
  "home field",
  "recent form",
  "efficiency",
  "other",
] as const;
export type Factor = (typeof FACTORS)[number];

/** Task 004 feature columns (adjust/features.ts) → factor. */
export const FEATURE_FACTOR: Readonly<Partial<Record<string, Factor>>> = {
  eloLogit: "team strength",
  fixLogit: "team strength",
  home: "home field",
  neutralHome: "home field",
  international: "home field",
  homePost2020: "home field",
  homeTrend: "home field",
  restDiff: "rest and travel",
  byeDiff: "rest and travel",
  shortDiff: "rest and travel",
  awayKm1000: "rest and travel",
  tzShift: "rest and travel",
  earlyWest: "rest and travel",
  qbAdj: "QB availability",
  olCluster: "injuries (non-QB)",
  injOL: "injuries (non-QB)",
  injSKILL: "injuries (non-QB)",
  injDL: "injuries (non-QB)",
  injLB: "injuries (non-QB)",
  injDB: "injuries (non-QB)",
};

/** @returns the factor of a Task 004 feature column; throws for an unmapped one */
export function factorOf(column: string): Factor {
  const f = FEATURE_FACTOR[column];
  if (!f) throw new Error(`column ${column} has no factor in the shared vocabulary`);
  return f;
}

/** One additive piece of a log-odds, in the shared vocabulary. */
export interface Term {
  factor: Factor;
  /** The model input or coefficient it came from. */
  source: string;
  value: number;
}

/** A model's log-odds for one game and the terms that build it. */
export interface ModelTerms {
  model: string;
  /** The model's actual log-odds (from its own prediction). */
  logit: number;
  terms: Term[];
}

/** @returns factor → sum of the terms of that factor (every factor present, 0 when absent) */
export function byFactor(terms: readonly Term[]): Record<Factor, number> {
  const out = Object.fromEntries(FACTORS.map((f) => [f, 0])) as Record<Factor, number>;
  for (const t of terms) out[t.factor] += t.value;
  return out;
}
