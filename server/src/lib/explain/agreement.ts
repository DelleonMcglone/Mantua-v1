/**
 * Task 009 — where models agree on a factor and where they differ: for
 * each factor at least two models have an input for, the models' own
 * contributions (log-odds) side by side; they agree when every value has
 * the same sign and they span at most 0.10. Pure.
 */

import type { GapAttribution } from "./attribution.ts";
import { FACTORS, type Factor } from "./vocabulary.ts";

export const AGREE_RANGE = 0.1;

export interface FactorAgreement {
  factor: Factor;
  values: { model: string; value: number }[];
  agree: boolean;
}

export function factorAgreement(
  gaps: readonly GapAttribution[],
  inputs: ReadonlyMap<string, ReadonlySet<Factor>>,
): FactorAgreement[] {
  return FACTORS.flatMap((factor) => {
    const values = gaps
      .filter((g) => inputs.get(g.model)?.has(factor))
      .map((g) => ({ model: g.model, value: g.byFactor[factor].model }));
    if (values.length < 2) return [];
    const v = values.map((x) => x.value);
    const sameSign = v.every((x) => x >= 0) || v.every((x) => x <= 0);
    return [{ factor, values, agree: sameSign && Math.max(...v) - Math.min(...v) <= AGREE_RANGE }];
  });
}
