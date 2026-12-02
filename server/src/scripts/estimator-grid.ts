/**
 * Task 003 (D-154) — walk-forward weight grid for the estimator, results
 * only: for each test season N, choose the weights with the lowest Brier
 * on the seasons before N, then score N with the production weights and
 * with the chosen ones. Prints the choice and both scores per season.
 *
 *   npm run estimator:grid -w @mantua/server -- seasons=2020-2025 [minTrain=1] [top=5]
 */

import { fromCanonical, outcomeOf, type Forecaster } from "../lib/benchmark/forecaster.ts";
import { decisionTime, type Decision } from "../lib/benchmark/harness.ts";
import { brier, type Pair } from "../lib/calibration/scores.ts";
import { LegacyEstimatorForecaster } from "../lib/benchmark/model-adapters.ts";
import { walkForwardSplits } from "../lib/benchmark/oos.ts";
import { calibrationFit } from "../lib/calibration/logistic.ts";
import { pickWeightsOnSeasons } from "../lib/benchmark/weights-grid.ts";
import { arg, fetchSchedule, seasonRange } from "./odds-shared.ts";
import { errorText } from "../lib/error-text.ts";

const f = (n: number | null | undefined, d = 4): string =>
  n === null || n === undefined ? "—" : n.toFixed(d);

async function main(): Promise<void> {
  const seasons = seasonRange(arg("seasons", "2020-2025"));
  const decision: Decision = { kind: "offset", hoursBefore: 1 };
  const games = (await fetchSchedule(seasons)).map(fromCanonical);
  const score = async (model: Forecaster, season: number): Promise<Pair[]> => {
    const pairs: Pair[] = [];
    for (const g of games) {
      const y = outcomeOf(g);
      if (g.season !== season || y === null) continue;
      const p = await model.predict(g.gameId, decisionTime(g, decision));
      if (p) pairs.push({ p: p.pHomeWin, y });
    }
    return pairs;
  };
  console.log(
    "| Test season | Train | Chosen margin/pt | margin cap | form gap | Train Brier | Prod Brier on test | Chosen Brier on test | Prod slope | Chosen slope |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const split of walkForwardSplits(seasons, Number(arg("minTrain", "1")))) {
    const season = split.testSeasons[0];
    const pick = await pickWeightsOnSeasons(
      games,
      split,
      decision,
      (c) => new LegacyEstimatorForecaster(games, c),
    );
    if (arg("top", "0") !== "0") {
      const top = [...pick.table]
        .sort((a, b) => a.brier - b.brier)
        .slice(0, Number(arg("top", "0")));
      for (const t of top)
        console.log(
          `  ${String(season)} train-Brier ${f(t.brier)} ← ${JSON.stringify(t.candidate)}`,
        );
    }
    const prod = await score(new LegacyEstimatorForecaster(games), season);
    const tuned = await score(new LegacyEstimatorForecaster(games, pick.chosen), season);
    console.log(
      `| ${String(season)} | ${split.trainSeasons.join(",")} | ${String(pick.chosen["marginBpsPerPoint"])} | ${String(pick.chosen["marginCapBps"])} | ${String(pick.chosen["formGapBps"])} | ${f(pick.trainBrier)} | ${f(brier(prod))} | ${f(brier(tuned))} | ${f(calibrationFit(prod)?.slope, 3)} | ${f(calibrationFit(tuned)?.slope, 3)} |`,
    );
  }
}

main().catch((e: unknown) => {
  console.error(errorText(e));
  process.exit(1);
});
