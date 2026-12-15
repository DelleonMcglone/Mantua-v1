import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nameFits, pickScheduleGame, type ScheduleGameRow } from "./team-game.ts";

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const row = (over: Partial<ScheduleGameRow>): ScheduleGameRow => ({
  providerEventId: "740001",
  league: "epl",
  homeTeam: "Liverpool",
  awayTeam: "Everton",
  status: "scheduled",
  startsAt: NOW + 24 * H,
  ...over,
});

void describe("a schedule league team's game by name (D-183)", () => {
  void it("matches whole words of a name only", () => {
    assert.equal(nameFits("Boston Celtics", "celtics"), true);
    assert.equal(nameFits("Manchester City", "Manchester City"), true);
    assert.equal(nameFits("Manchester City", "chester"), false);
    assert.equal(nameFits("Liverpool", "li"), false, "too short to mean a team");
  });

  void it("takes the live game, else the next one, with the side and the Draw flag", () => {
    const later = row({ providerEventId: "740002", startsAt: NOW + 72 * H });
    const away = row({
      providerEventId: "740003",
      homeTeam: "Arsenal",
      awayTeam: "Liverpool",
      startsAt: NOW + 48 * H,
    });
    assert.deepEqual(pickScheduleGame([later, away, row({})], "Liverpool", NOW), {
      status: "ok",
      providerEventId: "740001",
      league: "epl",
      teamSide: "home",
      team: "Liverpool",
      threeWay: true,
    });
    const live = row({ providerEventId: "740009", status: "in_progress", startsAt: NOW - H });
    const r = pickScheduleGame([row({}), live], "liverpool", NOW);
    assert.equal(r.status === "ok" && r.providerEventId, "740009");
    const onlyAway = pickScheduleGame([away], "Liverpool", NOW);
    assert.equal(onlyAway.status === "ok" && onlyAway.teamSide, "away");
    const nba = pickScheduleGame(
      [row({ league: "nba", homeTeam: "Boston Celtics", awayTeam: "New York Knicks" })],
      "Knicks",
      NOW,
    );
    assert.equal(nba.status === "ok" && nba.threeWay, false);
  });

  void it("refuses a name that fits several teams, and finds nothing past games", () => {
    const r = pickScheduleGame(
      [
        row({ league: "nhl", homeTeam: "Florida Panthers", awayTeam: "Boston Bruins" }),
        row({ league: "ncaaf", homeTeam: "Pittsburgh Panthers", awayTeam: "Navy Midshipmen" }),
      ],
      "Panthers",
      NOW,
    );
    assert.deepEqual(r, {
      status: "ambiguous",
      teams: [
        { team: "Florida Panthers", league: "NHL" },
        { team: "Pittsburgh Panthers", league: "NCAAF" },
      ],
    });
    assert.deepEqual(pickScheduleGame([row({ startsAt: NOW - 2 * H })], "Liverpool", NOW), {
      status: "not_found",
    });
    assert.deepEqual(pickScheduleGame([row({})], "Chelsea", NOW), { status: "not_found" });
  });
});
