/**
 * Task 003 (D-154) — the walk-forward fit of the estimator's logit
 * calibration, results only (no market needed): for each test season N,
 * fit slope and intercept on the estimator's forecasts for the seasons
 * before N, then score N raw and calibrated. Shows whether the stretch is
 * stable across seasons before it is wired into production.
 *
 *   npm run estimator:calibration -w @mantua/server -- seasons=2020-2025 [minTrain=1]
 */

import {
  CalibratedForecaster,
  fitCalibrationOnSeasons,
} from "../lib/benchmark/calibrated-forecaster.ts";
import { calibrationFit } from "../lib/calibration/logistic.ts";
import { fromCanonical, outcomeOf, type Forecaster } from "../lib/benchmark/forecaster.ts";
import { decisionTime, type Decision } from "../lib/benchmark/harness.ts";
import { brier, type Pair } from "../lib/calibration/scores.ts";
import { LegacyEstimatorForecaster } from "../lib/benchmark/model-adapters.ts";
import { walkForwardSplits } from "../lib/benchmark/oos.ts";
import { arg, fetchSchedule, seasonRange } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";

const f = (n: number | null | undefined, d = 4): string =>
  n === null || n === undefined ? "—" : n.toFixed(d);

async function main(): Promise<void> {
  const seasons = seasonRange(arg("seasons", "2020-2025"));
  const decision: Decision = { kind: "offset", hoursBefore: 1 };
  const games = (await fetchSchedule(seasons)).map(fromCanonical);
  const legacy = new LegacyEstimatorForecaster(games);
  const score = async (model: Forecaster, season: number): Promise<{ pairs: Pair[] }> => {
    const pairs: Pair[] = [];
    for (const g of games) {
      const y = outcomeOf(g);
      if (g.season !== season || y === null) continue;
      const p = await model.predict(g.gameId, decisionTime(g, decision));
      if (p) pairs.push({ p: p.pHomeWin, y });
    }
    return { pairs };
  };
  console.log(
    "| Test season | Train seasons | Fit n | Slope | Intercept | Raw Brier | Calibrated Brier | Raw slope on test | Calibrated slope on test |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const split of walkForwardSplits(seasons, Number(arg("minTrain", "1")))) {
    const season = split.testSeasons[0];
    const fit = await fitCalibrationOnSeasons(games, legacy, split, decision);
    if (!fit) continue;
    const cal = new CalibratedForecaster(legacy, fit, split.trainSeasons);
    const raw = await score(legacy, season);
    const adj = await score(cal, season);
    console.log(
      `| ${String(season)} | ${split.trainSeasons.join(", ")} | ${String(fit.n)} | ${f(fit.slope, 3)} | ${f(fit.intercept, 3)} | ${f(brier(raw.pairs))} | ${f(brier(adj.pairs))} | ${f(calibrationFit(raw.pairs)?.slope, 3)} | ${f(calibrationFit(adj.pairs)?.slope, 3)} |`,
    );
  }
}

main().catch((e: unknown) => {
  console.error(errorText(e));
  process.exit(1);
});
