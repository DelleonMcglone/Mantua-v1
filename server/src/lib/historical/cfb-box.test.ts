import assert from "node:assert/strict";
import { test } from "node:test";

import { assertUse } from "../data-sources/registry.ts";
import {
  TEAM_BOX_DATASETS,
  checkCompleteness,
  parseCfbTeamBoxCsv,
  parseDatasetCsv,
} from "./team-box.ts";

// Column order of the 2024 files (read 2026-12-15); rows are constructed.
const BOX_HEADER =
  "firstDowns,thirdDownEff,fourthDownEff,totalYards,netPassingYards,completionAttempts,yardsPerPass,rushingYards,rushingAttempts,yardsPerRushAttempt,totalPenaltiesYards,turnovers,fumblesLost,interceptions,possessionTime,team_id,team_abbreviation,team_name,home_away,game_id,season";
const SCHED_HEADER =
  "game_id,season,week,season_type,game_date,neutral_site,conference_competition,home_id,away_id,home_team,away_team,home_abbreviation,away_abbreviation,home_score,away_score,home_winner,away_winner,venue,attendance,status";

const box = (game: string, team: string, abbr: string, side: string): string =>
  `19,5-15,1-1,319,252,20/37,6.8,67,27,2.5,5-50,2,1,1,31:13,${team},${abbr},Name,${side},${game},2024`;
const sched = (
  game: string,
  home: string,
  away: string,
  hs: number,
  as: number,
  status = "STATUS_FINAL",
  type = "2",
): string =>
  `${game},2024,1,${type},2024-08-29T23:00Z,false,false,${home},${away},H,A,HH,AA,${String(hs)},${String(as)},true,false,Venue,17244,${status}`;
const LATER = new Date("2026-12-15T00:00:00Z");

void test("college football box rows take start, type and scores from the schedule", () => {
  const p = parseCfbTeamBoxCsv(
    [BOX_HEADER, box("401", "2803", "BRY", "away"), box("401", "48", "DEL", "home")].join("\n"),
    [SCHED_HEADER, sched("401", "48", "2803", 48, 17)].join("\n"),
    2024,
  );
  assert.deepEqual(p.rejected, []);
  const away = p.rows.at(0);
  assert.ok(away);
  assert.equal(away.providerOpponentId, "48");
  assert.equal(away.teamScore, 17);
  assert.equal(away.opponentScore, 48);
  assert.equal(away.seasonType, "regular");
  assert.equal(away.startTimeKnown, true);
  assert.equal(away.gameStartsAt.toISOString(), "2024-08-29T23:00:00.000Z");
  assert.equal(away.stats["third_down_conversions"], 5);
  assert.equal(away.stats["third_down_attempts"], 15);
  assert.equal(away.stats["completions"], 20);
  assert.equal(away.stats["pass_attempts"], 37);
  assert.equal(away.stats["penalty_yards"], 50);
  assert.equal(away.stats["possession_seconds"], 31 * 60 + 13);
  assert.equal(away.stats["interceptions_thrown"], 1);
  const c = checkCompleteness(
    p.rows,
    0,
    { ...TEAM_BOX_DATASETS.ncaaf, minLeagueTeams: null },
    2024,
    LATER,
  );
  assert.equal(c.pairedGames, 1);
  assert.equal(c.status, "complete", c.findings.join());
});

void test("cancelled games are skipped; unknown games, wrong sides and unfinished games are rejected", () => {
  const p = parseDatasetCsv(
    TEAM_BOX_DATASETS.ncaaf,
    [
      BOX_HEADER,
      box("402", "1", "A", "home"),
      box("402", "2", "B", "away"),
      box("403", "3", "C", "home"),
      box("404", "5", "E", "home"),
      box("405", "8", "H", "home"),
    ].join("\n"),
    2024,
    [
      SCHED_HEADER,
      sched("402", "1", "2", 0, 0, "STATUS_CANCELED"),
      sched("404", "6", "5", 1, 0),
      sched("405", "8", "9", 1, 0, "STATUS_IN_PROGRESS"),
    ].join("\n"),
  );
  assert.equal(p.skipped, 2);
  assert.equal(p.rowsRead, 3);
  assert.deepEqual(
    p.rejected.map((r) => r.reason),
    [
      "game 403 is not in the schedule",
      "team 5 is not the schedule's home team",
      "game status is STATUS_IN_PROGRESS",
    ],
  );
});

void test("college football needs its schedule file, and its ESPN source is approved for storing", () => {
  assert.throws(
    () => parseDatasetCsv(TEAM_BOX_DATASETS.ncaaf, BOX_HEADER, 2024),
    /needs its schedule file/,
  );
  assert.equal(assertUse("sdv-cfbfastr-espn", "ingest_store").id, "sdv-cfbfastr-espn");
  assert.throws(() => assertUse("sdv-cfbfastr", "ingest_store"));
});
