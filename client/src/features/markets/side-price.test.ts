import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatSidePrice,
  hasDrawMarket,
  marketSides,
  matchupLine,
  sidePaysIf,
  sideName,
  sidePriceBps,
  sideShort,
} from "./side-price.ts";
import type { SlateEvent } from "./use-slate.ts";

const teams = {
  home: { key: "h", name: "Fulham", abbreviation: "FUL" },
  away: { key: "a", name: "Brentford", abbreviation: "BRE" },
};

void test("the NFL: one number, the away price is its complement, no draw", () => {
  const nfl: Pick<SlateEvent, "homeWinProbabilityBps" | "marketPrices"> = {
    homeWinProbabilityBps: 6200,
  };
  assert.equal(sidePriceBps(nfl, 0), 6200);
  assert.equal(sidePriceBps(nfl, 1), 3800);
  assert.equal(sidePriceBps(nfl, 2), undefined);
  assert.equal(hasDrawMarket(nfl), false);
  assert.deepEqual(marketSides(nfl), [0, 1]);
  assert.equal(formatSidePrice(nfl, 1).cents, "38¢");
});

void test("three markets: each side has its own price, and the draw is a side", () => {
  const epl = {
    homeWinProbabilityBps: 4700,
    marketPrices: { homeBps: 4700, awayBps: 2500, drawBps: 2900 },
  };
  assert.equal(sidePriceBps(epl, 1), 2500); // its own pool, not 53
  assert.equal(sidePriceBps(epl, 2), 2900);
  assert.equal(hasDrawMarket(epl), true);
  assert.deepEqual(marketSides(epl), [0, 2, 1]);
  assert.equal(formatSidePrice(epl, 2).cents, "29¢");
});

void test("no price is a dash, never a default", () => {
  assert.equal(formatSidePrice({}, 0).cents, "—");
  assert.equal(formatSidePrice({}, 2).cents, "—");
});

void test("a side's name and short label", () => {
  assert.deepEqual(
    [0, 1, 2].map((s) => sideName(teams, s as 0 | 1 | 2)),
    ["Fulham", "Brentford", "Draw"],
  );
  assert.deepEqual(
    [0, 1, 2].map((s) => sideShort(teams, s as 0 | 1 | 2)),
    ["FUL", "BRE", "Draw"],
  );
});

void test("the sentences around a side read right for a team and for the draw", () => {
  assert.equal(sidePaysIf("Kansas City Chiefs"), "if the Kansas City Chiefs win");
  assert.equal(sidePaysIf("Draw"), "if the game ends in a draw");
  assert.equal(matchupLine(teams), "Brentford at Fulham");
  assert.equal(
    matchupLine({ ...teams, marketPrices: { homeBps: 1, awayBps: 1, drawBps: 1 } }),
    "Fulham v Brentford",
  );
});
