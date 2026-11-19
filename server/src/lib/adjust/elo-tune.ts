/**
 * Task 004 (WS1) — Elo parameters chosen on training seasons.
 *
 * Every grid point runs the walk-forward stream once over all seasons;
 * its Brier is kept per season, so a fold picks the point with the lowest
 * pooled Brier over ITS training seasons without re-running anything.
 * Grid: K 16–28, home 15–60 Elo points, between-season carry 0.35–0.8,
 * margin multiplier on/off. Pure.
 */

import type { BenchGame } from "../benchmark/forecaster.ts";
import { outcomeOf } from "../benchmark/forecaster.ts";
import { eloStream, type EloPoint, type EloStreamParams } from "./elo-stream.ts";
import { lossBrier } from "../calibration/scores.ts";
import { assertTrainable } from "../vault/seasons.ts";

export const ELO_GRID: EloStreamParams[] = [];
for (const k of [16, 20, 24, 28])
  for (const home of [15, 30, 45, 60])
    for (const carry of [0.35, 0.5, 0.65, 0.8])
      for (const mov of [true, false]) ELO_GRID.push({ k, home, carry, mov });

export interface EloRun {
  params: EloStreamParams;
  points: Map<string, EloPoint>;
  /** season → [sum of squared errors, games]. */
  bySeason: Map<number, [number, number]>;
}

export function runEloGrid(
  games: readonly BenchGame[],
  offsetMs: number,
  grid: readonly EloStreamParams[] = ELO_GRID,
): EloRun[] {
  return grid.map((params) => {
    const points = eloStream(games, offsetMs, params);
    const bySeason = new Map<number, [number, number]>();
    for (const g of games) {
      const y = outcomeOf(g);
      const p = points.get(g.gameId);
      if (y === null || !p) continue;
      const cur = bySeason.get(g.season) ?? [0, 0];
      bySeason.set(g.season, [cur[0] + lossBrier(p.pHome, y), cur[1] + 1]);
    }
    return { params, points, bySeason };
  });
}

/** The grid point with the lowest pooled Brier over the training seasons. */
export function chooseElo(runs: readonly EloRun[], trainSeasons: readonly number[]): EloRun {
  assertTrainable(trainSeasons, "chooseElo");
  const score = (r: EloRun) => {
    let se = 0;
    let n = 0;
    for (const s of trainSeasons) {
      const v = r.bySeason.get(s);
      if (v) [se, n] = [se + v[0], n + v[1]];
    }
    return n === 0 ? Number.POSITIVE_INFINITY : se / n;
  };
  return runs.reduce((a, b) => (score(b) < score(a) ? b : a));
}
