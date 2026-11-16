/**
 * Task 002 (D-153) — Mantua's models behind the forecaster interface.
 *
 * Adapters only; no model changes. Both read the schedule and build their
 * view from the finals KNOWN at the decision time: a game counts as known
 * once kickoff + `GAME_DURATION_MS` has passed, so a 1 pm final never
 * informs a 4:25 pm forecast made at 3:25 pm. `LegacyEstimatorForecaster`
 * runs the deployed estimator (`analyzeSide`, results-only facts, as the
 * Task 079 replay does) on the game's OWN season's finals only — the
 * production record, form, margin and head-to-head are season-scoped, so
 * a multi-season schedule must not leak earlier seasons into them. `EloForecaster` walks forward: ratings carried
 * through the declared training seasons, regressed between seasons, then
 * updated with the test season's known finals; it refuses to forecast a
 * game inside a training season.
 */

import { analyzeSide, ESTIMATOR_WEIGHTS } from "../agent/sports-intelligence.ts";
import {
  DEFAULT_ELO,
  eloExpectedHome,
  regressToMean,
  runElo,
  type EloParams,
} from "../forecast/elo.ts";
import { hashModelVersion } from "../forecast/model-version.ts";
import { factsAt, type GameRow } from "../forecast/reconstruct.ts";
import type { BenchGame, Forecast, Forecaster } from "./forecaster.ts";

/** Changes to how the adapter builds facts bump this, so a run id never collides with an earlier method. */
export const ADAPTER_REVISION = "season-scoped-facts-2026-11-16";

/** How long after kickoff a final is treated as known (NFL games run ~3 h 10 m). */
export const GAME_DURATION_MS = 3.5 * 3_600_000;

/** Finals whose game had ended by `atMs`, oldest first. */
export function knownFinalsAt(games: readonly BenchGame[], atMs: number): BenchGame[] {
  return games
    .filter(
      (g) => g.homeScore !== null && g.awayScore !== null && g.kickoffMs + GAME_DURATION_MS <= atMs,
    )
    .sort((a, b) => a.kickoffMs - b.kickoffMs);
}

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

export class LegacyEstimatorForecaster implements Forecaster {
  readonly source: string;
  readonly version: string;
  private readonly byId: Map<string, BenchGame>;
  private readonly games: readonly BenchGame[];
  private readonly overrides: Readonly<Partial<Record<string, number>>>;

  /**
   * @param overrides estimator weights to try in place of the deployed ones
   *   (evaluation only — the weight grid); the version hash includes them
   */
  constructor(
    games: readonly BenchGame[],
    overrides: Readonly<Partial<Record<string, number>>> = {},
  ) {
    this.games = games;
    this.byId = new Map(games.map((g) => [g.gameId, g]));
    this.overrides = overrides;
    const weights = { ...ESTIMATOR_WEIGHTS, ...(overrides as Record<string, number>) };
    const tag = Object.keys(overrides).length === 0 ? "legacy" : "legacy-tuned";
    this.version = `${tag}@${hashModelVersion({ model: "results-only-replay", prompt: ADAPTER_REVISION, tools: [], weights })}`;
    this.source = tag === "legacy" ? "legacy-estimator" : "legacy-estimator-tuned";
  }

  predict(gameId: string, asOf: number): Promise<Forecast | null> {
    const game = this.byId.get(gameId);
    if (!game) return Promise.resolve(null);
    const known = knownFinalsAt(
      this.games.filter((g) => g.season === game.season),
      asOf,
    ).map(toRow);
    const facts = factsAt(known, { ...toRow(game), startsAt: asOf });
    const bps = analyzeSide(facts, this.overrides).probabilityBps;
    return Promise.resolve({
      pHomeWin: bps / 10_000,
      asOf,
      source: this.source,
      metadata: { version: this.version, knownFinals: known.length, overrides: this.overrides },
    });
  }
}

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
