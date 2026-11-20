/**
 * Task 009 — the structured explanation of one game at one decision time,
 * the source of truth: the comparison, each model's factor attribution and
 * classification with its evidence, the out-of-sample track record of each
 * label (the exact cell, else the category's "any" cell), where models
 * agree on a factor, the thresholds, the versions, the pre-registered
 * advice, and the summary written only from these fields. Pure.
 */

import type { GapAttribution } from "./attribution.ts";
import { factorAgreement, type FactorAgreement } from "./agreement.ts";
import {
  classify,
  DOMINANT_SHARE,
  INPUT_MIN,
  MATERIAL,
  TIMING_MOVE,
  type Classification,
} from "./classify.ts";
import type { Comparison } from "./compare.ts";
import { summarize } from "./summary.ts";
import type { MarketMove } from "./timing.ts";
import { ANY, recordFor, type Cell } from "./track-record.ts";
import type { Factor } from "./vocabulary.ts";

export const EXPLANATION_SCHEMA = "explanation/1";

export interface ModelInput {
  gap: GapAttribution;
  inputs: ReadonlySet<Factor>;
  move: MarketMove | null;
  unconfirmed: readonly { factor: Factor; note: string }[];
}

export interface ModelExplanation {
  model: string;
  gap: GapAttribution;
  move: MarketMove | null;
  classification: Classification;
  /** One per label, in label order; null when no cell exists. */
  records: (Cell | null)[];
}

export type Advice = "investigate further" | "wait for more information" | "defer to the market";

export interface Explanation {
  schema: string;
  version: { explanation: string; synthesis: string };
  gameId: string;
  asOf: number;
  decision: string;
  thresholds: { material: number; dominantShare: number; timingMove: number; inputMin: number };
  comparison: Comparison;
  models: ModelExplanation[];
  agreement: FactorAgreement[];
  advice: Advice;
  summary: string;
}

export interface ExplainInput {
  comparison: Comparison;
  models: readonly ModelInput[];
  cells: readonly Cell[];
  version: { explanation: string; synthesis: string };
}

function advise(c: Comparison, models: readonly ModelExplanation[]): Advice {
  const material = models.filter((m) => m.classification.material);
  const records = material.flatMap((m) => m.records);
  const behind = records.some(
    (r) =>
      r?.judgement === "model lost to the market" ||
      r?.judgement === "market likely better informed",
  );
  if (c.evidence && material.length > 0 && !behind) return "investigate further";
  const unconfirmed = material.some((m) =>
    m.classification.labels.some(
      (l) => l.category === "input difference" && l.evidence.rule === "unconfirmed input",
    ),
  );
  if (c.decision === "kickoff − 24 h" && unconfirmed) return "wait for more information";
  return "defer to the market";
}

export function explain(i: ExplainInput): Explanation {
  const d = i.comparison.decision;
  const models = i.models.map((m) => {
    const classification = classify(m);
    const dom = classification.dominant?.source ?? "residual";
    return {
      model: m.gap.model,
      gap: m.gap,
      move: m.move,
      classification,
      records: classification.labels.map(
        (l) =>
          recordFor(i.cells, d, l.category, dom) ?? recordFor(i.cells, d, l.category, ANY) ?? null,
      ),
    };
  });
  const base = {
    schema: EXPLANATION_SCHEMA,
    version: i.version,
    gameId: i.comparison.gameId,
    asOf: i.comparison.asOf,
    decision: d,
    thresholds: {
      material: MATERIAL,
      dominantShare: DOMINANT_SHARE,
      timingMove: TIMING_MOVE,
      inputMin: INPUT_MIN,
    },
    comparison: i.comparison,
    models,
    agreement: factorAgreement(
      i.models.map((m) => m.gap),
      new Map(i.models.map((m) => [m.gap.model, m.inputs])),
    ),
    advice: advise(i.comparison, models),
  };
  return { ...base, summary: summarize(base) };
}
