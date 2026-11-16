/**
 * Task 002 (D-153) — the fair-comparison rules, applied once for every run.
 *
 * One decision time per game (kickoff − h, or kickoff for a closing-line
 * comparison); every forecaster is asked for its view as of that time;
 * only games where both answered and the outcome is binary are scored.
 * A forecast stamped after the decision time is a `LookAheadError`, never a
 * row. A closing-line forecaster is refused unless the run asked for a
 * closing comparison. Ties, open games, duplicates, games a forecaster
 * could not price and games from training seasons are counted, not scored.
 */

import type { BenchGame, Forecaster } from "./forecaster.ts";
import { outcomeOf } from "./forecaster.ts";
import type { Split } from "./oos.ts";

export type Decision = { kind: "offset"; hoursBefore: number } | { kind: "closing" };

export interface HarnessConfig {
  decision: Decision;
  split: Split;
}

export interface ScoredGame {
  gameId: string;
  season: number;
  week: number;
  seasonType: "REG" | "POST";
  kickoffMs: number;
  neutral: boolean;
  decisionMs: number;
  pModel: number;
  pMarket: number;
  y: 0 | 1;
  modelAsOf: number;
  marketAsOf: number;
}

export interface Dropped {
  ties: number;
  noOutcome: number;
  missingModel: number;
  missingMarket: number;
  duplicates: number;
  trainingSeason: number;
}

export interface HarnessResult {
  games: ScoredGame[];
  dropped: Dropped;
}

export class LookAheadError extends Error {
  constructor(source: string, gameId: string, asOf: number, decisionMs: number) {
    super(
      `${source} forecast for ${gameId} is as of ${new Date(asOf).toISOString()}, after the decision time ${new Date(decisionMs).toISOString()}`,
    );
    this.name = "LookAheadError";
  }
}

/** The moment every forecaster is asked about. */
export function decisionTime(game: BenchGame, d: Decision): number {
  return d.kind === "closing" ? game.kickoffMs : game.kickoffMs - d.hoursBefore * 3_600_000;
}

/**
 * Collect matched forecasts for the test seasons.
 * @param games the schedule (any seasons; only the split's test seasons are scored)
 * @param model the forecaster under test
 * @param market the benchmark forecaster
 */
export async function collectForecasts(
  games: readonly BenchGame[],
  model: Forecaster,
  market: Forecaster,
  config: HarnessConfig,
): Promise<HarnessResult> {
  if (market.closingLine && config.decision.kind !== "closing") {
    throw new Error(
      `${market.source} is a closing-line forecaster; it is admitted only with decision.kind = "closing"`,
    );
  }
  if (model.closingLine)
    throw new Error(`${model.source}: a closing-line forecaster cannot be the model under test`);
  const dropped: Dropped = {
    ties: 0,
    noOutcome: 0,
    missingModel: 0,
    missingMarket: 0,
    duplicates: 0,
    trainingSeason: 0,
  };
  const seen = new Set<string>();
  const out: ScoredGame[] = [];
  for (const g of games) {
    if (seen.has(g.gameId)) {
      dropped.duplicates += 1;
      continue;
    }
    seen.add(g.gameId);
    if (config.split.trainSeasons.includes(g.season)) {
      dropped.trainingSeason += 1;
      continue;
    }
    if (!config.split.testSeasons.includes(g.season)) continue;
    const y = outcomeOf(g);
    if (y === null) {
      if (g.homeScore !== null && g.awayScore !== null) dropped.ties += 1;
      else dropped.noOutcome += 1;
      continue;
    }
    const decisionMs = decisionTime(g, config.decision);
    const [fm, fk] = await Promise.all([
      model.predict(g.gameId, decisionMs),
      market.predict(g.gameId, decisionMs),
    ]);
    if (!fm) {
      dropped.missingModel += 1;
      continue;
    }
    if (!fk) {
      dropped.missingMarket += 1;
      continue;
    }
    if (fm.asOf > decisionMs) throw new LookAheadError(model.source, g.gameId, fm.asOf, decisionMs);
    if (fk.asOf > decisionMs)
      throw new LookAheadError(market.source, g.gameId, fk.asOf, decisionMs);
    out.push({
      gameId: g.gameId,
      season: g.season,
      week: g.week,
      seasonType: g.seasonType,
      kickoffMs: g.kickoffMs,
      neutral: g.neutral,
      decisionMs,
      pModel: fm.pHomeWin,
      pMarket: fk.pHomeWin,
      y,
      modelAsOf: fm.asOf,
      marketAsOf: fk.asOf,
    });
  }
  return { games: out, dropped };
}
