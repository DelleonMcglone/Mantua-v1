import assert from "node:assert/strict";
import { test } from "node:test";

import { assertUse } from "../data-sources/registry.ts";
import { TEAM_BOX_DATASETS, checkCompleteness, easternToUtc, parseDatasetCsv } from "./team-box.ts";

// Columns in the shape of nflverse's stats_team_week and games.csv (read
// 2026-12-15); rows are constructed.
const WEEK =
  "season,week,team,season_type,game_id,opponent_team,completions,passing_yards,passing_epa,fg_made_list";
const GAMES =
  "game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team,home_score,location,espn";
const LATER = new Date("2026-12-15T00:00:00Z");

void test("New York times become UTC on either side of daylight saving", () => {
  assert.equal(easternToUtc("2024-09-08", "13:00")?.toISOString(), "2024-09-08T17:00:00.000Z");
  assert.equal(easternToUtc("2024-12-08", "13:00")?.toISOString(), "2024-12-08T18:00:00.000Z");
  assert.equal(easternToUtc("2024-12-08", "TBD"), null);
});

void test("team stats join the schedule; relocated franchises match by their current code", () => {
  const p = parseDatasetCsv(
    TEAM_BOX_DATASETS.nfl,
    [
      WEEK,
      "2001,1,LV,REG,2001_01_OAK_KC,KC,20,250,3.5,40;33",
      "2001,1,KC,REG,2001_01_OAK_KC,LV,18,200,-1.2,",
    ].join("\n"),
    2001,
    [GAMES, "2001_01_OAK_KC,2001,REG,1,2001-09-09,Sunday,13:00,OAK,27,KC,24,Home,211"].join("\n"),
  );
  assert.deepEqual(p.rejected, []);
  const lv = p.rows.find((r) => r.providerTeamId === "LV");
  assert.ok(lv);
  assert.equal(lv.isHome, false);
  assert.equal(lv.teamScore, 27);
  assert.equal(lv.opponentScore, 24);
  assert.equal(lv.seasonType, "regular");
  assert.equal(lv.startTimeKnown, true);
  assert.equal(lv.gameStartsAt.toISOString(), "2001-09-09T17:00:00.000Z");
  assert.equal(lv.stats["passing_epa"], 3.5);
  assert.equal("fg_made_list" in lv.stats, false);
  const c = checkCompleteness(
    p.rows,
    0,
    { ...TEAM_BOX_DATASETS.nfl, regularSeasonGames: () => null },
    2001,
    LATER,
  );
  assert.equal(c.pairedGames, 1);
  assert.equal(c.status, "complete", c.findings.join());
});

void test("a row outside the schedule or for other teams is rejected; an unscored game is skipped", () => {
  const p = parseDatasetCsv(
    TEAM_BOX_DATASETS.nfl,
    [
      WEEK,
      "1999,9,,REG,1999_09_PHI_CAR,,0,0,,",
      "1999,1,BAL,REG,1999_01_XXX,LA,1,1,,",
      "1999,2,BUF,REG,1999_02_BUF_MIA,MIA,1,1,,",
    ].join("\n"),
    1999,
    [
      GAMES,
      "1999_09_PHI_CAR,1999,REG,9,1999-11-07,Sunday,13:00,PHI,7,CAR,33,Home,1",
      "1999_02_BUF_MIA,1999,REG,2,1999-09-19,Sunday,,BUF,,MIA,,Home,2",
    ].join("\n"),
  );
  assert.equal(p.skipped, 1);
  assert.deepEqual(
    p.rejected.map((r) => r.reason),
    [" v  is not the schedule's PHI at CAR", "game 1999_01_XXX is not in the schedule"],
  );
});

void test("nflverse, already in production use, is allowed to store", () => {
  assert.equal(assertUse("nflverse", "ingest_store").id, "nflverse");
});
