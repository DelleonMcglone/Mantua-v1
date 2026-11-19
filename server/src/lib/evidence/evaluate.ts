/**
 * Task 007 — one candidate at one decision time on one set of games: its
 * coverage, its calibration scorecard (Task 006's module), and the three
 * information tests against the market — the encompassing regression on
 * these games, the combination gain of a market + model blend fitted on
 * the development seasons and applied here unchanged, and the paired loss
 * difference of its own forecasts against the market's. The primary
 * analysis is the regular season; playoff games are scored separately and
 * only described (too few for a test). Pure.
 */

import { buildScorecard, type GameForecast, type Scorecard } from "../calibration/scorecard.ts";
import { SEGMENT_ORDER } from "../calibration/game-rows.ts";
import {
  combinationGain,
  fitCombination,
  pairedVsMarket,
  type Combination,
  type Gain,
  type Opts,
} from "./combination.ts";
import { encompassing, type Encompassing, type MarketRow } from "./encompassing.ts";

export interface Coverage {
  /** Scored games (final, no tie) in the target seasons. */
  games: number;
  /** Of those, games the candidate forecast. */
  forecast: number;
  /** Of those, games with a market forecast too: the tested set. */
  withMarket: number;
}

export interface EvalLine {
  model: string;
  kind: string;
  mode: string;
  coverage: Coverage;
  scorecard: Scorecard;
  encompassing: Encompassing | null;
  combination: Combination | null;
  gain: Gain | null;
  paired: Gain | null;
  playoffs: { n: number; paired: Gain | null };
}

/** Rows with a market forecast, as the information tests take them. */
export const marketRows = (rows: readonly GameForecast[]): MarketRow[] =>
  rows.flatMap((r) =>
    r.pMarket === null
      ? []
      : [{ gameId: r.gameId, season: r.season, y: r.y, market: r.pMarket, model: r.p }],
  );

export const isRegular = (r: GameForecast): boolean => r.segments["season type"] !== "playoffs";

export interface EvalInput {
  model: string;
  kind: string;
  mode: string;
  /** The candidate's forecasts on the target games, with outcome, market, base rate and segments. */
  rows: GameForecast[];
  /** Scored games in the target seasons, for coverage. */
  scoredGames: number;
  /** Development rows (market and the same candidate's walk-forward forecasts) for the combination fit. */
  dev: MarketRow[];
  meta: { setup: string; seasons: number[]; market: string; version: string };
  opts: Opts;
}

export function evaluateCandidate(i: EvalInput): EvalLine {
  const regular = i.rows.filter(isRegular);
  const tested = marketRows(regular);
  const combination = fitCombination(i.dev);
  const playoffRows = marketRows(i.rows.filter((r) => !isRegular(r)));
  return {
    model: i.model,
    kind: i.kind,
    mode: i.mode,
    coverage: {
      games: i.scoredGames,
      forecast: i.rows.length,
      withMarket: marketRows(i.rows).length,
    },
    scorecard: buildScorecard(
      {
        forecaster: i.model,
        version: i.meta.version,
        kind: i.kind,
        decision: i.mode,
        source: "backtest",
        seasons: i.meta.seasons,
        market: i.meta.market,
      },
      regular,
      {
        seed: i.opts.seed,
        resamples: i.opts.resamples,
        segmentOrder: { ...SEGMENT_ORDER, season: i.meta.seasons.map(String) },
      },
    ),
    encompassing: encompassing(tested),
    combination,
    gain: combination && tested.length ? combinationGain(tested, combination, i.opts) : null,
    paired: tested.length ? pairedVsMarket(tested, i.opts) : null,
    playoffs: {
      n: playoffRows.length,
      paired: playoffRows.length > 1 ? pairedVsMarket(playoffRows, i.opts) : null,
    },
  };
}
