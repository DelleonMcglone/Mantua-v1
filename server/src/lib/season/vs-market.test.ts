/**
 * Task 115 — a team against the closing price and the closing spread.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { teamVsMarket } from "./vs-market.ts";
import { seasonGame } from "./fixtures.ts";

void describe("teamVsMarket", () => {
  void it("sums wins above the closing price from the team's side, home or away", () => {
    const games = [
      // KC at home, 60% to win, won: +0.4.
      seasonGame({ id: "a", home: "nfl:KC", away: "nfl:DEN", score: [24, 17], bps: 6000 }),
      // KC away, home 70% so KC 30%, KC won: +0.7.
      seasonGame({ id: "b", home: "nfl:LV", away: "nfl:KC", score: [10, 20], bps: 7000 }),
      // KC at home, 80%, tie: −0.3.
      seasonGame({ id: "c", home: "nfl:KC", away: "nfl:LAC", score: [20, 20], bps: 8000 }),
      // No line: left out of the price figure.
      seasonGame({ id: "d", home: "nfl:KC", away: "nfl:BUF", score: [3, 30], bps: null }),
    ];
    const r = teamVsMarket("nfl:KC", games);
    assert.equal(r.games, 4);
    assert.equal(r.moneyline.games, 3);
    assert.equal(r.moneyline.expectedWins, 1.7);
    assert.equal(r.moneyline.actualWins, 2.5);
    assert.equal(r.moneyline.winsAbove?.value, 0.8);
    assert.equal(r.moneyline.label, "too few to judge");
  });

  void it("scores covers on the closing spread from the team's side", () => {
    const games = [
      // KC −3 at home, won by 7: cover by 4.
      seasonGame({ id: "a", home: "nfl:KC", away: "nfl:DEN", score: [24, 17], spread: -3 }),
      // KC away; home −6.5 so KC +6.5; lost by 7: no cover by 0.5.
      seasonGame({ id: "b", home: "nfl:LV", away: "nfl:KC", score: [27, 20], spread: -6.5 }),
      // KC −3, won by 3: push.
      seasonGame({ id: "c", home: "nfl:KC", away: "nfl:LAC", score: [23, 20], spread: -3 }),
    ];
    const s = teamVsMarket("nfl:KC", games).spread;
    assert.deepEqual([s.covers, s.nonCovers, s.pushes], [1, 1, 1]);
    assert.equal(s.games, 3);
    assert.equal(s.avgMarginVsSpread, 1.2);
    assert.equal(s.coverRate?.value, 0.5);
    assert.equal(s.label, "too few to judge");
  });

  void it("names a direction only when the interval clears chance", () => {
    const won = Array.from({ length: 12 }, (_, n) =>
      seasonGame({
        id: `w${String(n)}`,
        home: "nfl:KC",
        away: "nfl:DEN",
        score: [30, 10],
        bps: 4000,
      }),
    );
    assert.equal(teamVsMarket("nfl:KC", won).moneyline.label, "above the market");
    const mixed = won.map((g, n) => (n % 2 === 0 ? g : { ...g, homeScore: 10, awayScore: 30 }));
    assert.equal(teamVsMarket("nfl:KC", mixed).moneyline.label, "within the noise");
  });

  void it("is too few to judge with no games", () => {
    const r = teamVsMarket("nfl:KC", []);
    assert.equal(r.moneyline.winsAbove, null);
    assert.equal(r.spread.coverRate, null);
    assert.equal(r.spread.label, "too few to judge");
  });
});
