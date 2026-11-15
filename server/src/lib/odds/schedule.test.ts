import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseCanonicalGames } from "./schedule.ts";

const CSV = `game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team,home_score,location,result,total,overtime,old_game_id,gsis,nfl_detail_id,pfr,pff,espn,ftn,away_rest,home_rest,away_moneyline,home_moneyline,spread_line,away_spread_odds,home_spread_odds,total_line,under_odds,over_odds,div_game,roof,surface,temp,wind,away_qb_id,home_qb_id,away_qb_name,home_qb_name,away_coach,home_coach,referee,stadium_id,stadium
2023_01_DET_KC,2023,REG,1,2023-09-07,Thursday,20:20,DET,21,KC,20,Home,-1,41,0,2023090700,59013,,202309070kan,,401547353,,7,7,205,-250,4.5,-110,-110,53,-105,-115,0,outdoors,grass,,,,,,,,,,KAN00,GEHA Field at Arrowhead Stadium
2023_05_JAX_BUF,2023,REG,5,2023-10-08,Sunday,09:30,JAX,25,BUF,20,Neutral,-5,45,0,2023100800,59082,,202310080buf,,401547415,,7,7,230,-285,5.5,-105,-115,48.5,-110,-110,0,outdoors,grass,,,,,,,,,,LON00,Tottenham Hotspur Stadium
2023_22_SF_KC,2023,SB,22,2024-02-11,Sunday,18:30,SF,22,KC,25,Neutral,3,47,1,2024021100,59581,,202402110kan,,401547378,,14,14,-120,100,-2,-110,-110,47.5,-110,-110,0,closed,grass,,,,,,,,,,LAS00,Allegiant Stadium
2024_01_BAL_KC,2024,REG,1,2024-09-05,Thursday,20:20,BAL,,KC,,Home,,,,2024090500,,,,,401671789,,7,7,,,,,,,,,0,outdoors,grass,,,,,,,,,,KAN00,GEHA Field at Arrowhead Stadium
`;

void describe("parseCanonicalGames (Task 001)", () => {
  const games = parseCanonicalGames(CSV, new Set([2023]));
  void it("one row per game of the seasons asked for, regular season and playoffs", () => {
    assert.deepEqual(
      games.map((g) => g.gameId),
      ["2023_01_DET_KC", "2023_05_JAX_BUF", "2023_22_SF_KC"],
    );
    assert.deepEqual(
      games.map((g) => g.seasonType),
      ["REG", "REG", "POST"],
    );
  });
  void it("team keys through the alias table, Eastern kickoff to UTC, neutral site, ESPN id, scores", () => {
    const g = games[1];
    assert.ok(g);
    assert.equal(g.homeTeamKey, "nfl:BUF");
    assert.equal(g.awayTeamKey, "nfl:JAC");
    assert.equal(g.kickoffMs, Date.parse("2023-10-08T13:30:00Z")); // 09:30 EDT
    assert.equal(g.neutral, true);
    assert.equal(g.espnId, "401547415");
    assert.equal(g.homeScore, 20);
    assert.equal(g.awayScore, 25);
    assert.equal(g.week, 5);
    assert.equal(games[0]?.neutral, false);
  });
  void it("a future game has null scores", () => {
    const next = parseCanonicalGames(CSV, new Set([2024]));
    assert.equal(next.length, 1);
    assert.equal(next[0]?.homeScore, null);
    assert.equal(next[0]?.espnId, "401671789");
  });
  void it("null seasons means every season", () => {
    assert.equal(parseCanonicalGames(CSV, null).length, 4);
  });
});
