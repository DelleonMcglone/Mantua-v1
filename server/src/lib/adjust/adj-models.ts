/**
 * Task 004 — the components, the versions built from them, and how each
 * is fitted on training seasons only.
 *
 * A version is a list of components; each component is a set of feature
 * columns. The fit is a ridge logistic regression: strength and home-
 * field columns unpenalised (well identified on thousands of games), every
 * situational and player adjustment penalised (the shrinkage the brief
 * asks for on small-sample effects). The penalty, and for home field the
 * era treatment (fixed / post-2020 step / linear trend), with the designated home team at a neutral site on its own PENALISED column (0 unless the data earn it: "HFA = 0 or reduced", the brief\'s rule), are chosen on an
 * inner split of the training seasons: fit on all but the last two, score
 * the last two. The test season is never read. Pure.
 */

import type { FeatureRow } from "./features.ts";
import { GROUPS } from "./injury-load.ts";
import { predictLogit, ridgeLogistic } from "./ridge.ts";

export const COMPONENTS = {
  strength_fix: ["fixLogit"],
  strength_elo: ["eloLogit"],
  rest: ["restDiff", "byeDiff", "shortDiff"],
  travel: ["awayKm1000", "tzShift", "earlyWest"],
  qb: ["qbAdj"],
  injuries: [...GROUPS.map((g) => `inj${g}`), "olCluster"],
} as const;
export type Component = keyof typeof COMPONENTS | "hfa";
export type HfaMode = "const" | "fixed" | "era" | "trend";

export interface Spec {
  name: string;
  components: readonly Component[];
}

export const VERSIONS: readonly Spec[] = [
  { name: "v_a1", components: ["strength_fix", "strength_elo"] },
  { name: "v_a2", components: ["strength_fix", "strength_elo", "hfa", "rest", "travel"] },
  { name: "v_a3", components: ["strength_fix", "strength_elo", "hfa", "rest", "travel", "qb"] },
  {
    name: "v_a4",
    components: ["strength_fix", "strength_elo", "hfa", "rest", "travel", "qb", "injuries"],
  },
];

const HFA_COLUMNS: Record<HfaMode, string[]> = {
  const: ["const"],
  fixed: ["home", "neutralHome"],
  era: ["home", "homePost2020", "neutralHome"],
  trend: ["home", "homeTrend", "neutralHome"],
};
const FREE = new Set(["const", "home", "homePost2020", "homeTrend", "fixLogit", "eloLogit"]);
export const LAMBDAS = [0.3, 1, 3, 10, 30, 100] as const;

/** The design columns of a spec: v_a1 (no "hfa") keeps a constant home edge everywhere. */
export function columnsOf(spec: Spec, hfa: HfaMode, extra: readonly string[] = []): string[] {
  const cols = spec.components.includes("hfa")
    ? [...HFA_COLUMNS[hfa === "const" ? "fixed" : hfa]]
    : ["const"];
  for (const c of spec.components) if (c !== "hfa") cols.push(...COMPONENTS[c]);
  return [...cols, ...extra];
}

export interface FittedSpec {
  spec: Spec;
  columns: string[];
  beta: number[];
  lambda: number;
  hfa: HfaMode;
}

const design = (rows: readonly FeatureRow[], cols: readonly string[]) =>
  rows
    .filter((r) => r.y !== null)
    .map((r) => ({ x: cols.map((c) => r.x[c] ?? 0), y: r.y as 0 | 1 }));

export function fitOnce(
  rows: readonly FeatureRow[],
  spec: Spec,
  hfa: HfaMode,
  lambda: number,
  extra: readonly string[] = [],
): FittedSpec | null {
  const columns = columnsOf(spec, hfa, extra);
  const fit = ridgeLogistic(design(rows, columns), {
    lambda,
    unpenalized: columns.flatMap((c, i) => (FREE.has(c) ? [i] : [])),
  });
  return fit ? { spec, columns, beta: fit.beta, lambda, hfa } : null;
}

export const predictRow = (f: FittedSpec, r: FeatureRow): number =>
  1 /
  (1 +
    Math.exp(
      -predictLogit(
        f.beta,
        f.columns.map((c) => r.x[c] ?? 0),
      ),
    ));

const brierOn = (f: FittedSpec, rows: readonly FeatureRow[]): number => {
  const scored = rows.filter((r) => r.y !== null);
  return (
    scored.reduce((s, r) => s + (predictRow(f, r) - (r.y as number)) ** 2, 0) /
    Math.max(1, scored.length)
  );
};

/**
 * Fit on the training seasons, choosing λ (and the home-field era mode)
 * on an inner split: fit on all but the last two training seasons, score those two.
 */
export function fitSpec(
  rows: readonly FeatureRow[],
  trainSeasons: readonly number[],
  spec: Spec,
  extra: readonly string[] = [],
): FittedSpec | null {
  const train = rows.filter((r) => trainSeasons.includes(r.season));
  const sorted = [...trainSeasons].sort((a, b) => a - b);
  const valSeasons = sorted.slice(-2);
  const inner = train.filter((r) => !valSeasons.includes(r.season));
  const val = train.filter((r) => valSeasons.includes(r.season));
  const modes: HfaMode[] = spec.components.includes("hfa") ? ["fixed", "era", "trend"] : ["const"];
  let best: { lambda: number; hfa: HfaMode; score: number } | null = null;
  for (const hfa of modes)
    for (const lambda of LAMBDAS) {
      const f = fitOnce(inner, spec, hfa, lambda, extra);
      const score = f ? brierOn(f, val) : Number.POSITIVE_INFINITY;
      if (!best || score < best.score) best = { lambda, hfa, score };
    }
  return best ? fitOnce(train, spec, best.hfa, best.lambda, extra) : null;
}
