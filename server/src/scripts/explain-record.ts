/**
 * Task 009 — the track-record rows a set of cases gives: one row per label
 * of each material (model, game) disagreement with an outcome, with the
 * model's log loss minus the market's and the later line move signed
 * toward the model. Pairs that are not out-of-sample (a Task 003 version
 * whose weights were selected on that season or later) are left out and
 * counted.
 */

import { lossLog } from "../lib/calibration/scores.ts";
import type { RecordRow } from "../lib/explain/track-record.ts";
import type { GameCase } from "./explain-sets.ts";
import { TASK_003_SELECTED_THROUGH } from "./synthesis-data.ts";

/** Last season a model was fitted or selected on for a game of `season`. */
const trainedThrough = (model: string, season: number) =>
  Math.max(season - 1, TASK_003_SELECTED_THROUGH[model] ?? -Infinity);

/** @returns out-of-sample record rows, and how many in-sample (model, game) pairs were left out */
export function recordRows(cases: readonly GameCase[]): { rows: RecordRow[]; inSample: number } {
  const rows: RecordRow[] = [];
  let inSample = 0;
  for (const c of cases)
    for (const m of c.models) {
      if (!m.classification.material || c.y === null) continue;
      const through = trainedThrough(m.model, c.season);
      if (through >= c.season) {
        inSample += 1;
        continue;
      }
      for (const l of m.classification.labels)
        rows.push({
          season: c.season,
          trainedThrough: through,
          decision: c.decision,
          category: l.category,
          dominant: m.classification.dominant?.source ?? "residual",
          model: m.model,
          lossDiff: lossLog(m.p, c.y) - lossLog(c.market, c.y),
          clv: c.lineMove === null ? null : c.lineMove * Math.sign(m.gap.gap),
        });
    }
  return { rows, inSample };
}
