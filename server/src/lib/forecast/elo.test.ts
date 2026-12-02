import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ELO, eloExpectedHome, movMultiplier, regressToMean, runElo } from "./elo.ts";
import type { GameRow } from "./reconstruct.ts";

const DAY = 86_400_000;
const g = (
  id: string,
  day: number,
  home: string,
  away: string,
  hs: number,
  as: number,
  final = true,
): GameRow => ({
  id,
  startsAt: day * DAY,
  home,
  away,
  homeScore: hs,
  awayScore: as,
  final,
  week: day,
});

void describe("Elo experiment (Task 083, Phase 4)", () => {
  void it("equal teams at home are favoured by the home points, and never by anything else", () => {
    assert.ok(Math.abs(eloExpectedHome(1500, 1500, 0) - 0.5) < 1e-12);
    assert.ok(eloExpectedHome(1500, 1500, 55) > 0.5);
    assert.ok(Math.abs(eloExpectedHome(1500, 1500, 55) - 0.5786) < 0.001);
  });

  void it("uses the rating BEFORE each game and updates after it", () => {
    const { forecasts, ratings } = runElo([
      g("1", 1, "A", "B", 30, 10),
      g("2", 2, "B", "A", 20, 21),
    ]);
    // Game 1: both 1500 → home 57.9%.
    assert.equal(forecasts[0]?.homeProbabilityBps, 5785);
    assert.equal(forecasts[0]?.outcome, 1);
    // After A's 20-point win, A > 1500 > B, so B at home in game 2 is below the equal-teams number.
    assert.ok((forecasts[1]?.homeProbabilityBps ?? 0) < 5785);
    assert.ok((ratings.get("A") ?? 0) > 1500 && (ratings.get("B") ?? 0) < 1500);
    // Zero-sum.
    assert.ok(Math.abs((ratings.get("A") ?? 0) + (ratings.get("B") ?? 0) - 3000) < 1e-9);
  });

  void it("a seed is a preseason prior; an unplayed game forecasts but does not update", () => {
    const seed = new Map([["A", 1600]]);
    const { forecasts, ratings } = runElo([g("1", 1, "A", "B", 0, 0, false)], seed);
    assert.ok((forecasts[0]?.homeProbabilityBps ?? 0) > 5786);
    assert.equal(forecasts[0]?.outcome, null);
    assert.equal(ratings.size, 0);
  });

  void it("margin multiplier grows with margin and shrinks when the favourite wins big", () => {
    assert.ok(movMultiplier(20, 0) > movMultiplier(3, 0));
    assert.ok(movMultiplier(20, 200) < movMultiplier(20, 0));
  });

  void it("regressToMean keeps the carry share of the distance to base", () => {
    const next = regressToMean(new Map([["A", 1650]]), DEFAULT_ELO);
    assert.ok(Math.abs((next.get("A") ?? 0) - 1600) < 1e-9);
  });
});
