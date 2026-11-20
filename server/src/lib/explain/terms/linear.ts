/**
 * Task 009 — terms of a fitted linear predictor: coefficient × input per
 * column, each mapped to a factor, with the model's actual log-odds kept
 * beside them so any part the terms do not rebuild shows as residual.
 * Pure.
 */

import { toLogit } from "../../synthesis/terms.ts";
import type { Factor, ModelTerms, Term } from "../vocabulary.ts";

/**
 * @param columns fitted columns, aligned with beta
 * @param x the game's inputs
 * @param factor column → factor (throws when unmapped)
 * @param p the model's actual probability
 */
export function linearTerms(
  model: string,
  columns: readonly string[],
  beta: readonly number[],
  x: Readonly<Record<string, number>>,
  factor: (column: string) => Factor,
  p: number,
  offset: readonly Term[] = [],
): ModelTerms {
  const terms: Term[] = [...offset];
  columns.forEach((c, i) =>
    terms.push({ factor: factor(c), source: `${model}:${c}`, value: beta[i] * (x[c] ?? 0) }),
  );
  return { model, logit: toLogit(p), terms };
}

export function mapped(
  table: Readonly<Partial<Record<string, Factor>>>,
  fallback?: (c: string) => Factor,
) {
  return (c: string): Factor => {
    const f = table[c];
    if (f) return f;
    if (fallback) return fallback(c);
    throw new Error(`column ${c} has no factor`);
  };
}
