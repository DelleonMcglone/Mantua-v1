import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { candidateWeights, pickWeightsOnSeasons, WEIGHT_GRID } from "./weights-grid.ts";
import type { BenchGame, Forecast, Forecaster } from "./forecaster.ts";
import { declareSplit } from "./oos.ts";

void describe("weights grid (Task 003)", () => {
  void it("the grid is the cross product of the axes, defaults first", () => {
    const all = candidateWeights();
    assert.equal(
      all.length,
      WEIGHT_GRID.marginBpsPerPoint.length *
        WEIGHT_GRID.marginCapBps.length *
        WEIGHT_GRID.formGapBps.length,
    );
    assert.deepEqual(all[0], { marginBpsPerPoint: 0, marginCapBps: 1500, formGapBps: 2000 });
  });
  void it("picks the candidate with the lowest Brier on the training seasons only", async () => {
    const K = Date.parse("2024-09-08T17:00:00Z");
    const game = (id: string, season: number, home: number): BenchGame => ({
      gameId: id,
      season,
      week: 1,
      seasonType: "REG",
      home: "A",
      away: "B",
      kickoffMs: K,
      neutral: false,
      homeScore: home,
      awayScore: 10,
    });
    const games = [game("t1", 2024, 20), game("t2", 2024, 21), game("x1", 2025, 0)];
    // A factory whose quality depends on the candidate: bigger marginBpsPerPoint → closer to the truth on train games.
    const factory = (c: Record<string, number>): Forecaster => ({
      source: "f",
      version: "v",
      predict: (id, asOf): Promise<Forecast | null> =>
        Promise.resolve({
          pHomeWin: id.startsWith("t") ? 0.5 + c["marginBpsPerPoint"] / 1000 : 0.9,
          asOf,
          source: "f",
          metadata: {},
        }),
    });
    const pick = await pickWeightsOnSeasons(
      games,
      declareSplit([2024], [2025]),
      { kind: "offset", hoursBefore: 1 },
      factory,
    );
    assert.equal(pick.chosen["marginBpsPerPoint"], Math.max(...WEIGHT_GRID.marginBpsPerPoint));
    assert.equal(pick.trainGames, 2);
    assert.ok(pick.trainBrier < 0.25);
  });
});
