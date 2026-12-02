/**
 * Task 004 — precomputed predictions as a `Forecaster`, for the Task 002
 * harness. Every prediction was built from data public at kickoff −
 * offset; the forecaster answers only at exactly that decision time and
 * refuses any other, so a mismatched harness call cannot pass a forecast
 * off as earlier or later than it was made. Pure.
 */

import type { BenchGame, Forecast, Forecaster } from "../benchmark/forecaster.ts";

export function precomputedForecaster(
  source: string,
  version: string,
  games: readonly BenchGame[],
  predictions: ReadonlyMap<string, number>,
  offsetMs: number,
): Forecaster {
  const kick = new Map(games.map((g) => [g.gameId, g.kickoffMs]));
  return {
    source,
    version,
    predict: (gameId, asOf): Promise<Forecast | null> => {
      const p = predictions.get(gameId);
      const k = kick.get(gameId);
      if (p === undefined || k === undefined) return Promise.resolve(null);
      if (asOf !== k - offsetMs) {
        return Promise.reject(
          new Error(
            `${source}: ${gameId} was forecast at kickoff − ${String(offsetMs / 60_000)} min only`,
          ),
        );
      }
      return Promise.resolve({ pHomeWin: p, asOf, source, metadata: { version } });
    },
  };
}
