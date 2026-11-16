/**
 * Task 002 / 003 — the forecasters a run can ask for, by name, so the
 * command stays thin: `legacy` (the deployed estimator), `legacy-calibrated`
 * (the estimator under the logit stretch fitted on the training seasons),
 * `legacy-tuned` (weights chosen on the training seasons by the grid),
 * `legacy-tuned-calibrated` (both), `elo` (walk-forward). Pure apart from the fit's predictions.
 */

import { CalibratedForecaster, fitCalibrationOnSeasons } from "./calibrated-forecaster.ts";
import type { BenchGame, Forecaster } from "./forecaster.ts";
import type { Decision } from "./harness.ts";
import { EloForecaster, LegacyEstimatorForecaster } from "./model-adapters.ts";
import type { Split } from "./oos.ts";
import { pickWeightsOnSeasons } from "./weights-grid.ts";

export const MODEL_NAMES = [
  "legacy",
  "legacy-calibrated",
  "legacy-tuned",
  "legacy-tuned-calibrated",
  "elo",
] as const;
export type ModelName = (typeof MODEL_NAMES)[number];

/**
 * Build the named forecasters.
 * @throws when `legacy-calibrated` cannot be fitted (no training game with an outcome)
 */
export async function buildModels(
  names: readonly string[],
  games: readonly BenchGame[],
  split: Split,
  decision: Decision,
): Promise<Forecaster[]> {
  const out: Forecaster[] = [];
  const legacy = new LegacyEstimatorForecaster(games);
  for (const name of names) {
    if (name === "legacy") out.push(legacy);
    else if (name === "elo") out.push(new EloForecaster(games, split.trainSeasons));
    else if (name === "legacy-calibrated") {
      const fit = await fitCalibrationOnSeasons(games, legacy, split, decision);
      if (!fit) throw new Error("legacy-calibrated: no training game with an outcome to fit on");
      out.push(new CalibratedForecaster(legacy, fit, split.trainSeasons));
    } else if (name === "legacy-tuned" || name === "legacy-tuned-calibrated") {
      const pick = await pickWeightsOnSeasons(
        games,
        split,
        decision,
        (c) => new LegacyEstimatorForecaster(games, c),
      );
      const tuned = new LegacyEstimatorForecaster(games, pick.chosen);
      if (name === "legacy-tuned") out.push(tuned);
      else {
        const fit = await fitCalibrationOnSeasons(games, tuned, split, decision);
        if (!fit) throw new Error("legacy-tuned-calibrated: nothing to fit on");
        out.push(new CalibratedForecaster(tuned, fit, split.trainSeasons));
      }
    } else throw new Error(`unknown model "${name}"; known: ${MODEL_NAMES.join(", ")}`);
  }
  return out;
}
