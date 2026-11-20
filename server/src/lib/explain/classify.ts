/**
 * Task 009 — classifying a material disagreement by its likely source.
 * Material: |gap| ≥ 0.20 log-odds. Classification compares sources, where
 * the "team rating" source groups team strength, efficiency and recent
 * form (each model's own measure of how good the teams are) with the
 * market's price that no shared input explains (the market's own rating
 * beyond Elo); every other factor is its own source, and the residual is
 * only the model's unreconstructed part. The attribution itself is not
 * changed by this grouping. The dominant source is the largest |diff| if
 * its share of the total is at least 40%. Rules (each adds a label with
 * its evidence):
 *   information timing — the market moved ≥ 0.10 after the model's
 *     forecast, widening the gap;
 *   input difference — (a) the dominant source is one the model has no
 *     input for, or has no terms for on this game, and the market prices
 *     it at ≥ 0.10; (a2) any other factor the model has no input for that
 *     the market prices at ≥ 0.15; (b) an input is unconfirmed at kickoff −
 *     24 h and its factor's |diff| ≥ 0.10;
 *   valuation difference — a dominant non-rating factor the model has an
 *     input for, with a nonzero value on this game;
 *   structural — team rating dominates and the model has rating terms;
 *   unexplained — no source reaches 40%, the residual dominates, or no
 *     other rule fired.
 * Revised twice after the hand checks (docs/tasks/009). Pure.
 */

import type { GapAttribution } from "./attribution.ts";
import { RATING, RATING_FACTORS, sources, type Source } from "./sources.ts";
import type { MarketMove } from "./timing.ts";
import { FACTORS, type Factor } from "./vocabulary.ts";

export const MATERIAL = 0.2;
export const DOMINANT_SHARE = 0.4;
export const TIMING_MOVE = 0.1;
export const INPUT_MIN = 0.1;
/** A factor the model has no input for, priced by the market at least this much, is a missing input even when not dominant. */
export const MISSING_PRICE = 0.15;

export type Category =
  | "information timing"
  | "input difference"
  | "valuation difference"
  | "structural"
  | "unexplained";

export type { Source };

export interface Label {
  category: Category;
  evidence: Record<string, number | string>;
}

export interface ClassifyInput {
  gap: GapAttribution;
  inputs: ReadonlySet<Factor>;
  move: MarketMove | null;
  unconfirmed: readonly { factor: Factor; note: string }[];
}

export interface Classification {
  material: boolean;
  dominant: { source: Source; share: number } | null;
  labels: Label[];
}

export function classify(i: ClassifyInput): Classification {
  const g = i.gap;
  if (Math.abs(g.gap) < MATERIAL) return { material: false, dominant: null, labels: [] };
  const src = sources(g);
  const total = src.reduce((s, x) => s + Math.abs(x.d), 0);
  const top = src.reduce((a, b) => (Math.abs(b.d) > Math.abs(a.d) ? b : a));
  const share = total > 0 ? Math.abs(top.d) / total : 0;
  const dominant = share >= DOMINANT_SHARE ? { source: top.source, share } : null;
  const labels: Label[] = [];
  const m = i.move;
  if (m && Math.abs(m.net) >= TIMING_MOVE && m.net * g.gap < 0)
    labels.push({
      category: "information timing",
      evidence: { net: m.net, maxUp: m.maxUp, maxDown: m.maxDown, snapshots: m.points },
    });
  const d = dominant ? top : null;
  const rating = d?.source === RATING;
  const hasInput =
    d !== null &&
    (rating
      ? RATING_FACTORS.some((f) => i.inputs.has(f)) && d.model !== 0
      : d.source !== "residual" && i.inputs.has(d.source as Factor));
  if (d && d.source !== "residual" && !hasInput && Math.abs(d.market) >= INPUT_MIN)
    labels.push({
      category: "input difference",
      evidence: { rule: "missing input", source: d.source, marketPrice: d.market },
    });
  for (const f of FACTORS)
    if (
      !RATING_FACTORS.includes(f) &&
      f !== d?.source &&
      !i.inputs.has(f) &&
      Math.abs(g.byFactor[f].market) >= MISSING_PRICE
    )
      labels.push({
        category: "input difference",
        evidence: {
          rule: "missing input (secondary)",
          source: f,
          marketPrice: g.byFactor[f].market,
        },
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
  if (d && !rating && d.source !== "residual" && hasInput && d.model !== 0)
    labels.push({
      category: "valuation difference",
      evidence: { factor: d.source, model: d.model, market: d.market, share },
    });
  if (d && rating && hasInput)
    labels.push({ category: "structural", evidence: { model: d.model, market: d.market, share } });
  if (!d || d.source === "residual" || labels.length === 0)
    labels.push({
      category: "unexplained",
      evidence: {
        topShare: share,
        residual: g.residual.value,
        rule: !d
          ? "no dominant source"
          : d.source === "residual"
            ? "residual dominates"
            : "no rule fired",
      },
    });
  return { material: true, dominant, labels };
}
