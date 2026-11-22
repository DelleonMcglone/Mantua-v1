/**
 * Task 021 — what the thesis reads from a Task 009 explanation, for the
 * signal's own model: its gap to the market in points, the disagreement
 * type, the factor contributions (log-odds, largest first), the record of
 * that disagreement type and the information-timing move. Nothing is
 * computed: each value is the explanation's own. Pure.
 */

import type { Explanation } from "../explain/explain.ts";
import type { ExplanationPart } from "./types.ts";

/**
 * @param e the explanation of the game at this decision time (Task 009)
 * @param model the approved signal's model
 * @returns the part the thesis uses, or null when the explanation does not cover the model
 */
export function fromExplanation(e: Explanation, model: string): ExplanationPart | null {
  const m = e.models.find((x) => x.model === model);
  if (!m) return null;
  const labels = m.classification.labels;
  const timing = labels.some((l) => l.category === "information timing");
  const record = m.records.find((r) => r !== null) ?? null;
  return {
    model,
    gapPoints: e.comparison.rows.find((r) => r.name === model)?.gapPoints ?? null,
    category: labels.at(0)?.category ?? null,
    factors: Object.entries(m.gap.byFactor)
      .map(([factor, g]) => ({ factor, model: g.model, market: g.market, diff: g.diff }))
      .filter((f) => f.diff !== 0)
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)),
    record: record ? { n: record.n, judgement: record.judgement } : null,
    marketMove: timing && m.move ? m.move.net : null,
  };
}
