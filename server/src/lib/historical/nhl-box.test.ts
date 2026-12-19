import assert from "node:assert/strict";
import { test } from "node:test";

import { assertProfile, assertUse } from "../data-sources/registry.ts";
import {
  TEAM_BOX_DATASETS,
  checkCompleteness,
  nhlSeasonTypeOf,
  parseDatasetCsv,
  parseNhlTeamBoxCsv,
} from "./team-box.ts";

// The 2025 file's column order (read 2026-12-15); rows below are constructed.
const HEADER =
  "home_away,team_id,team_abbrev,team_name,goals,shots_on_goal,pim,hits,blocked_shots,giveaways,takeaways,power_play_goals,faceoff_win_pctg,saves,save_pctg,goals_against,game_id,season,game_date";

function half(o: {
  game: string;
  team: string;
  ha: string;
  goals: number;
  against: number;
  season?: string;
  date?: string;
}): string {
  return [
    o.ha,
    o.team,
    `T${o.team}`,
    "Name",
    o.goals,
    "30",
    "8",
    "20",
    "12",
    "9",
    "4",
    "1",
    "0.5264",
    "25",
    "0.9",
    o.against,
    o.game,
    o.season ?? "20242025",
    o.date ?? "2024-10-04",
  ].join(",");
}
const nhlGame = (
  id: string,
  home: string,
  away: string,
  hg: number,
  ag: number,
  extra = {},
): string[] => [
  half({ game: id, team: away, ha: "away", goals: ag, against: hg, ...extra }),
  half({ game: id, team: home, ha: "home", goals: hg, against: ag, ...extra }),
];
const LATER = new Date("2026-12-15T00:00:00Z");

void test("NHL season type comes from the game id", () => {
  assert.equal(nhlSeasonTypeOf("2024010001"), "preseason");
  assert.equal(nhlSeasonTypeOf("2024020001"), "regular");
  assert.equal(nhlSeasonTypeOf("2024030111"), "postseason");
  assert.equal(nhlSeasonTypeOf("2024040001"), "other");
});

void test("NHL rows take the opponent from the other row, the date without a time, and the eight-digit season", () => {
  const p = parseNhlTeamBoxCsv([HEADER, ...nhlGame("2024020001", "7", "1", 1, 4)].join("\n"), 2025);
  assert.deepEqual(p.rejected, []);
  assert.equal(p.rows.length, 2);
  const away = p.rows.find((r) => !r.isHome);
  assert.ok(away);
  assert.equal(away.providerTeamId, "1");
  assert.equal(away.providerOpponentId, "7");
  assert.equal(away.teamScore, 4);
  assert.equal(away.opponentScore, 1);
  assert.equal(away.seasonType, "regular");
  assert.equal(away.startTimeKnown, false);
  assert.equal(away.gameStartsAt.toISOString(), "2024-10-04T05:00:00.000Z");
  assert.equal(away.stats["shots_on_goal"], 30);
  assert.equal(away.stats["faceoff_win_pctg"], 0.5264);
  const c = checkCompleteness(
    p.rows,
    0,
    { ...TEAM_BOX_DATASETS.nhl, regularSeasonGames: () => null },
    2025,
    LATER,
  );
  assert.equal(c.pairedGames, 1);
  assert.equal(c.status, "complete", c.findings.join());
});

void test("NHL: a game without two rows, or of the wrong season, is rejected whole", () => {
  const csv = [
    HEADER,
    half({ game: "2024020002", team: "1", ha: "home", goals: 2, against: 1 }),
    ...nhlGame("2023020001", "7", "1", 1, 4, { season: "20232024" }),
  ].join("\n");
  const p = parseNhlTeamBoxCsv(csv, 2025);
  assert.equal(p.rows.length, 0);
  assert.equal(p.rejected.length, 3);
  assert.match(p.rejected.map((r) => r.reason).join(";"), /game has 1 rows, not 2/);
  assert.match(p.rejected.map((r) => r.reason).join(";"), /season 20232024 is not the file's 2025/);
});

void test("NHL: the opponent's score is the other row's goals, not the goalie's goals against", () => {
  // An empty-net goal: home scored 3, the away goalie was charged with 2.
  const csv = [
    HEADER,
    half({ game: "2024020003", team: "1", ha: "away", goals: 1, against: 2 }),
    half({ game: "2024020003", team: "7", ha: "home", goals: 3, against: 1 }),
  ].join("\n");
  const p = parseDatasetCsv(TEAM_BOX_DATASETS.nhl, csv, 2025);
  const away = p.rows.find((r) => !r.isHome);
  assert.ok(away);
  assert.equal(away.opponentScore, 3);
  assert.equal(away.stats["goals_against"], 2);
  const c = checkCompleteness(p.rows, 0, TEAM_BOX_DATASETS.nhl, 2025, LATER);
  assert.equal(c.inconsistentGames, 0);
});

void test("NHL: two rows on the same side of one game are caught by the completeness check", () => {
  const csv = [
    HEADER,
    half({ game: "2024020004", team: "1", ha: "home", goals: 3, against: 2 }),
    half({ game: "2024020004", team: "7", ha: "home", goals: 2, against: 3 }),
  ].join("\n");
  const p = parseDatasetCsv(TEAM_BOX_DATASETS.nhl, csv, 2025);
  const c = checkCompleteness(p.rows, 0, TEAM_BOX_DATASETS.nhl, 2025, LATER);
  assert.equal(c.inconsistentGames, 1);
});

void test("NHL may be dry-run and, since OD-10, stored", () => {
  assert.equal(assertProfile("sdv-fastrhockey").id, "sdv-fastrhockey");
  // OD-10 (2026-12-16): the owner confirmed storing with the NHL terms in view.
  assert.equal(assertUse("sdv-fastrhockey", "ingest_store").id, "sdv-fastrhockey");
  assert.throws(() => assertProfile("moneypuck"), /needs_owner/);
  assert.throws(() => assertProfile("understat"), /licence not read/);
  assert.throws(() => assertProfile("football-data-co-uk"), /commercial use not permitted/);
  assert.throws(() => assertProfile("nope"), /not in the data-source registry/);
});
