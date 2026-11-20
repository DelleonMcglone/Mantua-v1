/**
 * Task 009 — classifying a material disagreement by its likely source,
 * with the pre-registered thresholds (docs/tasks/009). A disagreement is
 * material at |gap| ≥ 0.20 log-odds. The dominant source is the factor (or
 * the residual) with the largest |diff|, if its share of Σ|diff| + |residual|
 * is at least 40%. Every rule that fires adds a label with its evidence:
 *   information timing — the market moved ≥ 0.10 after the model's
 *     forecast, widening the gap;
 *   input difference — (a) the dominant factor is one the model has no
 *     input for and the market prices it at ≥ 0.10; (b) an input is
 *     unconfirmed at kickoff − 24 h and its factor's |diff| ≥ 0.10;
 *   valuation difference — a non-strength dominant factor the model has an
 *     input for, with a nonzero value on this game;
 *   structural — team strength dominates;
 *   unexplained — the residual dominates, or no source reaches 40%.
 * Pure.
 */

import type { GapAttribution } from "./attribution.ts";
import type { MarketMove } from "./timing.ts";
import { FACTORS, type Factor } from "./vocabulary.ts";

export const MATERIAL = 0.2;
export const DOMINANT_SHARE = 0.4;
export const TIMING_MOVE = 0.1;
export const INPUT_MIN = 0.1;

export type Category =
  | "information timing"
  | "input difference"
  | "valuation difference"
  | "structural"
  | "unexplained";

export interface Label {
  category: Category;
  evidence: Record<string, number | string>;
}

export interface ClassifyInput {
  gap: GapAttribution;
  /** Factors the model has an input for. */
  inputs: ReadonlySet<Factor>;
  /** The market's move from the model's forecast time to as_of, if known. */
  move: MarketMove | null;
  /** Inputs not yet settled at the decision time (kickoff − 24 h only). */
  unconfirmed: readonly { factor: Factor; note: string }[];
}

export interface Classification {
  material: boolean;
  dominant: { source: Factor | "residual"; share: number } | null;
  labels: Label[];
}

export function classify(i: ClassifyInput): Classification {
  const g = i.gap;
  if (Math.abs(g.gap) < MATERIAL) return { material: false, dominant: null, labels: [] };
  const sources = [
    ...FACTORS.map((f): { source: Factor | "residual"; d: number } => ({
      source: f,
      d: g.byFactor[f].diff,
    })),
    { source: "residual" as const, d: g.residual.value },
  ];
  const total = sources.reduce((s, x) => s + Math.abs(x.d), 0);
  const top = sources.reduce((a, b) => (Math.abs(b.d) > Math.abs(a.d) ? b : a));
  const share = total > 0 ? Math.abs(top.d) / total : 0;
  const dominant = share >= DOMINANT_SHARE ? { source: top.source, share } : null;
  const labels: Label[] = [];
  const m = i.move;
  if (m && Math.abs(m.net) >= TIMING_MOVE && m.net * g.gap < 0)
    labels.push({
      category: "information timing",
      evidence: { net: m.net, maxUp: m.maxUp, maxDown: m.maxDown, snapshots: m.points },
    });
  const d = dominant?.source;
  if (d && d !== "residual" && !i.inputs.has(d) && Math.abs(g.byFactor[d].market) >= INPUT_MIN)
    labels.push({
      category: "input difference",
      evidence: { rule: "missing input", factor: d, marketPrice: g.byFactor[d].market },
    });
  for (const u of i.unconfirmed)
    if (Math.abs(g.byFactor[u.factor].diff) >= INPUT_MIN)
      labels.push({
        category: "input difference",
        evidence: {
          rule: "unconfirmed input",
          factor: u.factor,
          note: u.note,
          diff: g.byFactor[u.factor].diff,
        },
      });
  if (
    d &&
    d !== "residual" &&
    d !== "team strength" &&
    i.inputs.has(d) &&
    g.byFactor[d].model !== 0
  )
    labels.push({
      category: "valuation difference",
      evidence: { factor: d, model: g.byFactor[d].model, market: g.byFactor[d].market, share },
    });
  if (d === "team strength")
    labels.push({
      category: "structural",
      evidence: { model: g.byFactor[d].model, market: g.byFactor[d].market, share },
    });
  if (!dominant || d === "residual")
    labels.push({
      category: "unexplained",
      evidence: { residual: g.residual.value, topShare: share },
    });
  return { material: true, dominant, labels };
}
