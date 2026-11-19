/**
 * Task 002 (D-153) — the Elo candidate behind the forecaster interface,
 * walking forward: ratings carried through the declared training seasons,
 * regressed between seasons, then updated only with the test season's
 * finals known at the decision time (`knownFinalsAt`). It refuses to
 * forecast a game inside a training season. Adapter only; the model is
 * `lib/forecast/elo.ts`.
 */

import {
  DEFAULT_ELO,
  eloExpectedHome,
  regressToMean,
  runElo,
  type EloParams,
} from "../forecast/elo.ts";
import type { GameRow } from "../forecast/reconstruct.ts";
import type { BenchGame, Forecast, Forecaster } from "./forecaster.ts";
import { knownFinalsAt } from "./model-adapters.ts";

const toRow = (g: BenchGame): GameRow => ({
  id: g.gameId,
  startsAt: g.kickoffMs,
  home: g.home,
  away: g.away,
  homeScore: g.homeScore ?? 0,
  awayScore: g.awayScore ?? 0,
  final: g.homeScore !== null && g.awayScore !== null,
  week: g.week,
  neutral: g.neutral,
});

export class EloForecaster implements Forecaster {
  readonly source = "elo-walk-forward";
  readonly version: string;
  private readonly byId: Map<string, BenchGame>;
  private readonly seed: Map<string, number>;
  private readonly lastTrain: number;
  private readonly games: readonly BenchGame[];
  readonly trainSeasons: readonly number[];
  private readonly params: EloParams;

  constructor(
    games: readonly BenchGame[],
    trainSeasons: readonly number[],
    params: EloParams = DEFAULT_ELO,
  ) {
    this.games = games;
    this.trainSeasons = trainSeasons;
    this.params = params;
    this.byId = new Map(games.map((g) => [g.gameId, g]));
    this.version = `elo@k${String(params.k)}-h${String(params.home)}-c${params.carry.toFixed(3)}`;
    let seed = new Map<string, number>();
    for (const s of [...trainSeasons].sort((a, b) => a - b)) {
      seed = regressToMean(this.ratingsAfter(s, Number.POSITIVE_INFINITY, seed), params);
    }
    this.seed = seed;
    this.lastTrain = Math.max(...trainSeasons);
  }

  /** Ratings after running one season's finals known at `atMs`, from a seed. */
  private ratingsAfter(season: number, atMs: number, seed: ReadonlyMap<string, number>) {
    const rows = knownFinalsAt(
      this.games.filter((g) => g.season === season),
      atMs,
    ).map(toRow);
    return runElo(rows, seed, this.params).ratings;
  }

  predict(gameId: string, asOf: number): Promise<Forecast | null> {
    const game = this.byId.get(gameId);
    if (!game) return Promise.resolve(null);
    if (this.trainSeasons.includes(game.season)) {
      return Promise.reject(
        new Error(`EloForecaster: ${gameId} is in a training season (${String(game.season)})`),
      );
    }
    let seed: ReadonlyMap<string, number> = this.seed;
    for (let s = this.lastTrain + 1; s < game.season; s += 1) {
      seed = regressToMean(this.ratingsAfter(s, Number.POSITIVE_INFINITY, seed), this.params);
    }
    const r = this.ratingsAfter(game.season, asOf, seed);
    const rating = (t: string) => r.get(t) ?? seed.get(t) ?? this.params.base;
    const p = eloExpectedHome(
      rating(game.home),
      rating(game.away),
      game.neutral ? 0 : this.params.home,
    );
    return Promise.resolve({
      pHomeWin: p,
      asOf,
      source: this.source,
      metadata: { version: this.version, trainSeasons: [...this.trainSeasons] },
    });
  }
}
