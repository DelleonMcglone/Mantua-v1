/**
 * Task 008 — what the weight fit may learn from. Every row must be an
 * out-of-sample forecast (its candidates fitted only on seasons before the
 * row's season — checked per row and, for the models being fitted, per
 * forecast), never a vault season (Task 007 guard) and never a season in
 * the evaluation window. Any violation throws, so a weight can never be
 * fitted on in-sample predictions, the vault or the data it is judged on.
 */

import { assertTrainable } from "../vault/seasons.ts";
import type { SynthRow } from "./types.ts";

/**
 * @param rows the rows about to be fitted on
 * @param evaluation the seasons the result will be judged on
 * @param models the models being fitted (their forecasts' own provenance is checked)
 * @param where the caller, for the message
 */
export function assertWeightFitRows(
  rows: readonly SynthRow[],
  evaluation: readonly number[],
  models: readonly string[] = [],
  where = "synthesis weight fit",
): void {
  for (const r of rows) {
    const through = Math.max(
      r.trainedThrough,
      ...models.map((m) => r.forecasts[m]?.trainedThrough ?? -Infinity),
    );
    if (through >= r.season)
      throw new Error(
        `${where}: ${r.gameId} is an in-sample prediction (fitted through ${String(through)})`,
      );
  }
  const seasons = new Set(rows.map((r) => r.season));
  assertTrainable(seasons, where);
  const overlap = evaluation.filter((s) => seasons.has(s));
  if (overlap.length)
    throw new Error(`${where}: seasons ${overlap.join(", ")} are in the evaluation window`);
}
