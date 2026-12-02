/**
 * Task 007 — what the power, rehearsal and vault scripts share: building
 * every candidate's forecasts for a setup at both decision times, turning
 * them into scorecard rows with the market and a base rate, the
 * development rows the combinations are fitted on, and the full
 * evaluation (verdict lines, segment map, economic check).
 */

import type { DecisionMode } from "../lib/adjust/qb-adjust.ts";
import { outcomeOf } from "../lib/benchmark/forecaster.ts";
import { toGameForecasts } from "../lib/calibration/game-rows.ts";
import type { GameForecast } from "../lib/calibration/scorecard.ts";
import type { Opts } from "../lib/evidence/combination.ts";
import { simulateBets, type BetResult } from "../lib/evidence/economic.ts";
import {
  evaluateCandidate,
  isRegular,
  marketRows,
  type EvalLine,
} from "../lib/evidence/evaluate.ts";
import { segmentMap, type SegmentCell } from "../lib/evidence/segment-map.ts";
import { frozenForecasts, type Forecasts, type Setup } from "../lib/vault/frozen.ts";
import type { ModelData } from "./models-data.ts";

export const MODES: readonly DecisionMode[] = ["report", "inactives"];
export const LABEL: Record<DecisionMode, string> = {
  report: "kickoff − 24 h",
  inactives: "kickoff − 1 h",
};

export interface Built {
  data: ModelData;
  setup: Setup;
  forecasts: Record<DecisionMode, Forecasts>;
  /** One base rate for every test season: the home-win rate of the training seasons (no test outcome enters it). */
  base: Map<number, number>;
}

/** Every candidate's forecasts at both decision times. */
export async function build(data: ModelData, setup: Setup): Promise<Built> {
  const extra = {
    eff: { linesBySeason: data.linesBySeason, kickoffOf: data.ctx.kickoffOf },
    teamStats: data.teamStats,
    closing: data.closing,
  };
  const forecasts = {} as Record<DecisionMode, Forecasts>;
  for (const mode of MODES) forecasts[mode] = await frozenForecasts(data.ctx, extra, setup, mode);
  const plan = setup.plan;
  const firstTest = Math.min(...setup.tests);
  const inTrain = (season: number) =>
    typeof plan === "number" ? season >= plan && season < firstTest : plan.fixed.includes(season);
  let wins = 0;
  let n = 0;
  for (const g of data.ctx.games) {
    const y = outcomeOf(g);
    if (y === null || !inTrain(g.season)) continue;
    wins += y;
    n += 1;
  }
  const rate = wins / Math.max(1, n);
  return { data, setup, forecasts, base: new Map(setup.tests.map((s) => [s, rate])) };
}

/** A candidate's scorecard rows on the setup's test seasons. */
export const rowsOf = (b: Built, mode: DecisionMode, model: string): GameForecast[] =>
  toGameForecasts(
    b.forecasts[mode].byModel.get(model) ?? new Map(),
    b.forecasts[mode].rows,
    b.setup.tests,
    b.data.closing,
    b.base,
  );

export const scoredGames = (b: Built): number =>
  b.data.ctx.games.filter((g) => b.setup.tests.includes(g.season) && outcomeOf(g) !== null).length;

export interface Evaluation {
  lines: EvalLine[];
  cells: SegmentCell[];
  economic: { model: string; fee: number; r: BetResult }[];
}

/**
 * @param target the setup under test
 * @param dev the development forecasts the combinations are fitted on
 * @param odds closing American moneylines of the target games (empty: no economic check)
 */
export function evaluate(
  target: Built,
  dev: Built,
  odds: ReadonlyMap<string, { home: number; away: number }>,
  opts: Opts,
): Evaluation {
  const lines: EvalLine[] = [];
  const cellInputs = [];
  for (const mode of MODES)
    for (const model of target.forecasts[mode].byModel.keys()) {
      const rows = rowsOf(target, mode, model);
      const line = evaluateCandidate({
        model,
        kind: target.forecasts[mode].kind.get(model) ?? "",
        mode: LABEL[mode],
        rows,
        scoredGames: scoredGames(target),
        dev: marketRows(rowsOf(dev, mode, model)),
        meta: {
          setup: target.setup.name,
          seasons: target.setup.tests,
          market: "closing line (nflverse, no vig)",
          version: "frozen",
        },
        opts,
      });
      lines.push(line);
      cellInputs.push({ model, mode: LABEL[mode], rows, combination: line.combination });
    }
  const economic = [...target.forecasts.inactives.byModel.keys()].flatMap((model) => {
    const priced = rowsOf(target, "inactives", model)
      .filter(isRegular)
      .flatMap((r) => {
        const o = odds.get(r.gameId);
        return o
          ? [{ gameId: r.gameId, pModel: r.p, homeOdds: o.home, awayOdds: o.away, y: r.y }]
          : [];
      });
    return [0, 0.02].map((fee) => ({
      model,
      fee,
      r: simulateBets(priced, {
        threshold: 0.03,
        feeOnWinnings: fee,
        seed: opts.seed,
        resamples: opts.resamples,
      }),
    }));
  });
  return { lines, cells: segmentMap(cellInputs, opts), economic };
}
