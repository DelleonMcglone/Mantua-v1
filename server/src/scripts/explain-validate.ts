/**
 * Task 009 — validation over every case: the attribution sum check
 * (Σ factor differences + residual − gap) and the model-reconstruction
 * residual for every model, and the label counts per case set.
 */

import { MODEL_UNRECONSTRUCTED, sumCheck } from "../lib/explain/attribution.ts";
import type { GameCase } from "./explain-sets.ts";

export interface ModelCheck {
  model: string;
  gaps: number;
  maxSumError: number;
  maxReconstruction: number;
}

export function checks(cases: readonly GameCase[]): ModelCheck[] {
  const by = new Map<string, ModelCheck>();
  for (const c of cases)
    for (const m of c.models) {
      const k = by.get(m.model) ?? {
        model: m.model,
        gaps: 0,
        maxSumError: 0,
        maxReconstruction: 0,
      };
      k.gaps += 1;
      k.maxSumError = Math.max(k.maxSumError, Math.abs(sumCheck(m.gap)));
      const rec = m.gap.residual.parts.find((p) => p.name === MODEL_UNRECONSTRUCTED)?.value ?? 0;
      k.maxReconstruction = Math.max(k.maxReconstruction, Math.abs(rec));
      by.set(m.model, k);
    }
  return [...by.values()];
}

/** set → category → number of labelled (model, game) disagreements; and material/total counts. */
export function labelCounts(cases: readonly GameCase[]) {
  const out: Record<string, Record<string, number>> = {};
  for (const c of cases) {
    const s = (out[c.set] ??= { "(model, game) pairs": 0, material: 0 });
    for (const m of c.models) {
      s["(model, game) pairs"] += 1;
      if (m.classification.material) s.material += 1;
      for (const l of m.classification.labels) s[l.category] = (s[l.category] ?? 0) + 1;
    }
  }
  return out;
}
