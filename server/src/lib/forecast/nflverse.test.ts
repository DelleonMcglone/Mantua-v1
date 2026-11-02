import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { easternToUtcMs, noVigHomeBps, parseNflverseGames } from "./nflverse.ts";

const CSV = [
  "game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team,home_score,espn,away_moneyline,home_moneyline,spread_line",
  "2026_08_CAR_GB,2026,REG,8,2026-10-29,Thursday,20:15,CAR,19,GB,27,401873023,160,-192,3.5",
  "2026_09_X_Y,2026,REG,9,2026-11-01,Sunday,13:00,X,,Y,,401873099,NA,NA,NA",
  "2025_01_A_B,2025,REG,1,2025-09-04,Thursday,20:20,A,20,B,24,401000000,250,-300,6.5",
  "2026_20_P_Q,2026,POST,20,2027-01-10,Sunday,16:30,P,,Q,,401999999,100,-120,1.5",
].join("\n");

void describe("nflverse parser (Task 081)", () => {
  void it("keeps one season's regular-season games with closing no-vig lines", () => {
    const games = parseNflverseGames(CSV, 2026);
    assert.deepEqual(
      games.map((g) => g.gameId),
      ["2026_08_CAR_GB", "2026_09_X_Y"],
    );
    const gb = games[0];
    assert.ok(gb);
    assert.equal(gb.home, "GB");
    assert.equal(gb.espnId, "401873023");
    assert.equal(gb.homeScore, 27);
    // −192 → 0.6575, +160 → 0.3846; proportional → 0.6309
    assert.equal(gb.closingHomeBps, 6309);
    assert.equal(gb.kickoffMs, Date.parse("2026-10-30T00:15:00Z"));
  });

  void it("a game without lines or scores carries nulls, never zeros", () => {
    const g = parseNflverseGames(CSV, 2026)[1];
    assert.ok(g);
    assert.equal(g.closingHomeBps, null);
    assert.equal(g.homeMoneyline, null);
    assert.equal(g.homeScore, null);
  });

  void it("Eastern → UTC honours daylight saving", () => {
    assert.equal(easternToUtcMs("2026-10-29", "20:15"), Date.parse("2026-10-30T00:15:00Z")); // EDT
    assert.equal(easternToUtcMs("2026-11-08", "13:00"), Date.parse("2026-11-08T18:00:00Z")); // EST
  });

  void it("noVigHomeBps is the proportional method and null when a side is missing", () => {
    assert.equal(noVigHomeBps(-180, 150), 6164);
    assert.equal(noVigHomeBps(-180, null), null);
  });
});
