/**
 * Task 003 (D-155) — a registry version as a forecaster, and the
 * disagreement summary the brief asks for.
 *
 * The estimator runs with the version's pinned weights; when the version
 * names a calibrator it is fitted on the CALIBRATION seasons' games at the
 * decision time — never train, never test — and stamped on every
 * forecast with its parameters. `disagreementSummary` histograms model −
 * market and counts the "edges" (0.10 or more against the market) on the
 * underdog and on the favourite, with how often the model's side won.
 */

import { fitCalibrator, type Calibrator } from "./calibrators.ts";
import { type BenchGame, type Forecast, type Forecaster, outcomeOf } from "./forecaster.ts";
import { decisionTime, type Decision, type ScoredGame } from "./harness.ts";
import { type Pair } from "../calibration/scores.ts";
import { LegacyEstimatorForecaster } from "./model-adapters.ts";
import type { ThreeWaySplit } from "./oos.ts";
import type { ModelVersion } from "./versions.ts";
import { assertTrainable } from "../vault/seasons.ts";

export const EDGE_THRESHOLD = 0.1;

export async function forecasterForVersion(
  v: ModelVersion,
  games: readonly BenchGame[],
  split: ThreeWaySplit,
  decision: Decision,
): Promise<Forecaster> {
  assertTrainable([...split.trainSeasons, ...split.calibrationSeasons], `version ${v.name}`);
  const base = new LegacyEstimatorForecaster(games, v.overrides);
  let calibrator: Calibrator | null = null;
  let fittedN = 0;
  if (v.calibrator) {
    const pairs: Pair[] = [];
    for (const g of games) {
      const y = outcomeOf(g);
      if (!split.calibrationSeasons.includes(g.season) || y === null) continue;
      const f = await base.predict(g.gameId, decisionTime(g, decision));
      if (f) pairs.push({ p: f.pHomeWin, y });
    }
    calibrator = fitCalibrator(v.calibrator, pairs);
    if (!calibrator)
      throw new Error(
        `${v.name}: the ${v.calibrator} calibrator could not be fitted on ${String(pairs.length)} games`,
      );
    fittedN = pairs.length;
  }
  const stamp = calibrator
    ? {
        name: calibrator.name,
        params: calibrator.params,
        fittedOn: split.calibrationSeasons,
        n: fittedN,
      }
    : null;
  return {
    source: v.name,
    version: `${v.name}@${base.version.split("@")[1] ?? ""}${calibrator ? `+${calibrator.name}` : ""}`,
    predict: async (gameId, asOf): Promise<Forecast | null> => {
      const raw = await base.predict(gameId, asOf);
      if (!raw) return null;
      return {
        pHomeWin: calibrator ? calibrator.apply(raw.pHomeWin) : raw.pHomeWin,
        asOf: raw.asOf,
        source: v.name,
        metadata: { ...raw.metadata, rawPHomeWin: raw.pHomeWin, calibrator: stamp },
      };
    },
  };
}

export interface DisagreementSummary {
  /** Model − market, 0.05-wide bins from −0.5 to 0.5. */
  histogram: { from: number; to: number; n: number }[];
  meanAbsGap: number;
  /** Model at least 0.10 more favourable to the market's underdog than the market. */
  underdogEdges: { n: number; modelSideWon: number };
  favouriteEdges: { n: number; modelSideWon: number };
}

export function disagreementSummary(games: readonly ScoredGame[]): DisagreementSummary {
  const histogram = Array.from({ length: 20 }, (_, i) => ({
    from: -0.5 + i * 0.05,
    to: -0.45 + i * 0.05,
    n: 0,
  }));
  let abs = 0;
  const dog = { n: 0, modelSideWon: 0 };
  const fav = { n: 0, modelSideWon: 0 };
  for (const g of games) {
    const gap = g.pModel - g.pMarket;
    abs += Math.abs(gap);
    const bin = histogram[Math.min(19, Math.max(0, Math.floor((gap + 0.5) / 0.05)))];
    bin.n += 1;
    const favHome = g.pMarket >= 0.5;
    const towardDog = favHome ? -gap : gap;
    const dogWon = favHome ? g.y === 0 : g.y === 1;
    if (towardDog >= EDGE_THRESHOLD) {
      dog.n += 1;
      if (dogWon) dog.modelSideWon += 1;
    } else if (towardDog <= -EDGE_THRESHOLD) {
      fav.n += 1;
      if (!dogWon) fav.modelSideWon += 1;
    }
  }
  return {
    histogram,
    meanAbsGap: games.length ? abs / games.length : 0,
    underdogEdges: dog,
    favouriteEdges: fav,
  };
}
