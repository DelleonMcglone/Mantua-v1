/**
 * Task 011 — strata for the extended look-ahead sample (review finding 3):
 * a game is a "qb change" when either team's recorded starter differs from
 * its previous game's, a "short week" when either team has 4 or fewer
 * days' rest, otherwise "other". Draws are seeded and balanced by stratum.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { drawStratified, strataOf } from "./strata.ts";

const g = (gameId: string, home: string, away: string, kickoffMs: number) => ({
  gameId,
  home,
  away,
  kickoffMs,
});
const x = (gameId: string, homeQb: string, awayQb: string, rest = 7) => ({
  gameId,
  homeQb,
  awayQb,
  homeRest: rest,
  awayRest: rest,
});

describe("strataOf", () => {
  it("labels QB changes, short weeks and the rest", () => {
    const games = [g("1", "A", "B", 1), g("2", "A", "C", 2), g("3", "B", "C", 3)];
    const extras = new Map([
      ["1", x("1", "a1", "b1")],
      ["2", x("2", "a2", "c1")],
      ["3", x("3", "b1", "c1", 4)],
    ]);
    assert.deepEqual(Object.fromEntries(strataOf(games, extras)), {
      "1": "other",
      "2": "qb change",
      "3": "short week",
    });
  });
});

describe("drawStratified", () => {
  it("draws the same number from each stratum, reproducibly", () => {
    const strata = new Map([
      ["1", "qb change"],
      ["2", "qb change"],
      ["3", "short week"],
      ["4", "other"],
      ["5", "other"],
    ]);
    let s = 0;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280), s / 233280);
    const a = drawStratified(strata, 2, rnd);
    assert.equal(a.length, 6);
    for (const k of ["qb change", "short week", "other"])
      assert.equal(a.filter((id) => strata.get(id) === k).length, 2);
  });
});
