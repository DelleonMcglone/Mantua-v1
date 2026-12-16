import assert from "node:assert/strict";
import { test } from "node:test";

import {
  TEAM_BOX_DATASETS,
  blockingFaults,
  checkCompleteness,
  csvRecords,
  parseStart,
  parseTeamBoxCsv,
  planInsert,
  seasonTypeOf,
  splitCsvLine,
} from "./team-box.ts";

// The dictionary's column order (hoopR-nba-data docs/datasets/team_box.md).
const HEADER =
  "game_id,season,season_type,game_date,game_date_time,team_id,team_uid,team_slug,team_location,team_name,team_abbreviation,team_display_name,team_short_display_name,team_color,team_alternate_color,team_logo,team_home_away,team_score,team_winner,assists,blocks,defensive_rebounds,fast_break_points,field_goal_pct,field_goals_made,field_goals_attempted,flagrant_fouls,fouls,free_throw_pct,free_throws_made,free_throws_attempted,largest_lead,lead_changes,lead_percentage,offensive_rebounds,points_in_paint,steals,team_turnovers,technical_fouls,three_point_field_goal_pct,three_point_field_goals_made,three_point_field_goals_attempted,total_rebounds,total_technical_fouls,total_turnovers,turnover_points,turnovers,opponent_team_id,opponent_team_uid,opponent_team_slug,opponent_team_location,opponent_team_name,opponent_team_abbreviation,opponent_team_display_name,opponent_team_short_display_name,opponent_team_color,opponent_team_alternate_color,opponent_team_logo,opponent_team_score";

/** A constructed row (not real data) in the dictionary's layout. */
function row(o: {
  game: string;
  team: string;
  opp: string;
  ha: "home" | "away";
  score: number;
  oppScore: number;
  type?: string;
  start?: string;
  season?: number;
}): string {
  const cols = HEADER.split(",");
  const v: Record<string, string> = {
    game_id: o.game,
    season: String(o.season ?? 2025),
    season_type: o.type ?? "2",
    game_date: "2024-10-22",
    game_date_time: o.start ?? "2024-10-22T19:30:00.000000-0400",
    team_id: o.team,
    team_abbreviation: `T${o.team}`,
    team_display_name: `"Team, ${o.team}"`,
    team_home_away: o.ha,
    team_score: String(o.score),
    team_winner: String(o.score > o.oppScore),
    field_goals_made: "40",
    field_goals_attempted: "88",
    turnovers: "12",
    fast_break_points: "14",
    largest_lead: "NA",
    opponent_team_id: o.opp,
    opponent_team_score: String(o.oppScore),
  };
  return cols.map((c) => v[c] ?? "").join(",");
}

const game = (
  id: string,
  home: string,
  away: string,
  hs: number,
  as: number,
  extra = {},
): string[] => [
  row({ game: id, team: home, opp: away, ha: "home", score: hs, oppScore: as, ...extra }),
  row({ game: id, team: away, opp: home, ha: "away", score: as, oppScore: hs, ...extra }),
];

const LATER = new Date("2026-12-15T00:00:00Z");

void test("splitCsvLine handles quotes, commas in quotes and doubled quotes", () => {
  assert.deepEqual(splitCsvLine('a,"b, c","d ""e""",'), ["a", "b, c", 'd "e"', ""]);
});

void test("parseStart accepts offsets with and without colons, and Z; refuses a bare time", () => {
  assert.equal(
    parseStart("2024-10-22T19:30:00.000000-0400")?.toISOString(),
    "2024-10-22T23:30:00.000Z",
  );
  assert.equal(parseStart("2024-10-22 19:30:00-04:00")?.toISOString(), "2024-10-22T23:30:00.000Z");
  assert.equal(parseStart("2024-10-22T23:30Z")?.toISOString(), "2024-10-22T23:30:00.000Z");
  assert.equal(parseStart("2024-10-22T19:30:00"), null);
  assert.equal(parseStart(""), null);
});

void test("season type codes", () => {
  assert.equal(seasonTypeOf("1"), "preseason");
  assert.equal(seasonTypeOf("2"), "regular");
  assert.equal(seasonTypeOf("3"), "postseason");
  assert.equal(seasonTypeOf("5"), "other");
});

void test("parse keeps valid rows with stats and hashes, and rejects bad ones with a reason", () => {
  const csv = [
    HEADER,
    ...game("401", "1", "2", 110, 104),
    row({ game: "402", team: "3", opp: "4", ha: "home", score: 99, oppScore: 98, season: 2024 }),
    row({
      game: "403",
      team: "3",
      opp: "4",
      ha: "home",
      score: 99,
      oppScore: 98,
      start: "2024-10-22T19:30:00",
    }),
    "",
  ].join("\n");
  const r = parseTeamBoxCsv(csv, 2025);
  assert.equal(r.rowsRead, 4);
  assert.equal(r.rows.length, 2);
  assert.deepEqual(
    r.rejected.map((x) => x.reason),
    ["season 2024 is not the file's 2025", "game start missing or without a time zone"],
  );
  const [home] = r.rows;
  assert.ok(home);
  assert.equal(home.isHome, true);
  assert.equal(home.teamAbbreviation, "T1");
  assert.equal(home.stats["field_goals_made"], 40);
  assert.equal(home.stats["fast_break_points"], 14);
  assert.equal(home.stats["largest_lead"], null);
  assert.equal(home.stats["assists"], null);
  assert.equal(home.contentHash.length, 64);
  assert.notEqual(home.contentHash, r.rows[1]?.contentHash);
});

void test("parse refuses a file without the required columns", () => {
  assert.throws(() => parseTeamBoxCsv("game_id,season\n1,2025", 2025), /missing columns/);
});

void test("the same input hashes the same", () => {
  const csv = [HEADER, ...game("401", "1", "2", 110, 104)].join("\n");
  assert.equal(
    parseTeamBoxCsv(csv, 2025).rows[0]?.contentHash,
    parseTeamBoxCsv(csv, 2025).rows[0]?.contentHash,
  );
});

void test("completeness: a finished season of paired, agreeing games is complete when per-team counts are not fixed", () => {
  const csv = [HEADER, ...game("1", "10", "20", 70, 60), ...game("2", "20", "10", 65, 66)].join(
    "\n",
  );
  const p = parseTeamBoxCsv(csv, 2025);
  const noFloor = { ...TEAM_BOX_DATASETS.ncaam, minLeagueTeams: null };
  const c = checkCompleteness(p.rows, 0, noFloor, 2025, LATER);
  assert.equal(c.status, "complete");
  assert.equal(c.games, 2);
  assert.equal(c.pairedGames, 2);
  assert.equal(c.regularGamesPerTeam, null);
  assert.equal(c.exhibitionTeams, 2);
  assert.deepEqual(blockingFaults(c, p.rowsRead), []);
});

/** A season of `n` games between two teams, ids starting at `from`. */
function series(home: string, away: string, n: number, from: number, season = 2025): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i += 1)
    out.push(...game(String(from + i), home, away, 100, 90, { season }));
  return out;
}

void test("completeness: NBA flags league teams short of 82 regular-season games, but not in an irregular season", () => {
  const csv = [HEADER, ...series("10", "20", 12, 1)].join("\n");
  const c = checkCompleteness(
    parseTeamBoxCsv(csv, 2025).rows,
    0,
    TEAM_BOX_DATASETS.nba,
    2025,
    LATER,
  );
  assert.equal(c.status, "incomplete");
  assert.match(c.findings.join(), /expected 82/);
  const csv2 = [HEADER, ...series("10", "20", 12, 1, 2020)].join("\n");
  const c2 = checkCompleteness(
    parseTeamBoxCsv(csv2, 2020).rows,
    0,
    TEAM_BOX_DATASETS.nba,
    2020,
    LATER,
  );
  assert.equal(c2.status, "complete");
});

void test("completeness: NBA allows the cup final's 83rd game for two teams and leaves All-Star teams out", () => {
  const lines = (season: number) => [
    ...series("10", "20", 82, 1, season),
    ...series("30", "40", 82, 1000, season),
    // Cup final between 10 and 30.
    ...game("5000", "10", "30", 100, 95, { season }),
    // All-Star tournament teams, coded as regular season.
    ...game("6000", "130579", "130581", 40, 38, { season }),
  ];
  const c = checkCompleteness(
    parseTeamBoxCsv([HEADER, ...lines(2025)].join("\n"), 2025).rows,
    0,
    TEAM_BOX_DATASETS.nba,
    2025,
    LATER,
  );
  assert.equal(c.status, "complete", c.findings.join());
  assert.deepEqual(c.regularGamesPerTeam, { min: 82, max: 83, teams: 4 });
  assert.equal(c.exhibitionTeams, 2);
  // Before the cup existed, an 83rd game is a finding.
  const c2 = checkCompleteness(
    parseTeamBoxCsv([HEADER, ...lines(2023)].join("\n"), 2023).rows,
    0,
    TEAM_BOX_DATASETS.nba,
    2023,
    LATER,
  );
  assert.equal(c2.status, "incomplete");
});

void test("completeness: disagreeing rows, duplicates and one-sided NBA games are found", () => {
  const csv = [
    HEADER,
    row({ game: "1", team: "10", opp: "20", ha: "home", score: 100, oppScore: 90 }),
    row({ game: "1", team: "20", opp: "10", ha: "away", score: 91, oppScore: 100 }),
    ...game("2", "10", "20", 80, 70),
    row({ game: "2", team: "10", opp: "20", ha: "home", score: 80, oppScore: 70 }),
    row({ game: "3", team: "10", opp: "30", ha: "home", score: 80, oppScore: 70 }),
  ].join("\n");
  const p = parseTeamBoxCsv(csv, 2025);
  const c = checkCompleteness(p.rows, 0, TEAM_BOX_DATASETS.nba, 2025, LATER);
  assert.equal(c.inconsistentGames, 1);
  assert.equal(c.duplicateRows, 1);
  assert.equal(c.unpairedGames, 1);
  assert.match(c.findings.join(";"), /one row/);
  assert.deepEqual(blockingFaults(c, p.rowsRead), [
    "duplicate rows",
    "games whose two rows disagree",
  ]);
});

void test("completeness: a season with a game in the last 30 days may still be in play", () => {
  const csv = [
    HEADER,
    ...game("1", "10", "20", 70, 60, { start: "2026-12-10T19:00:00Z", season: 2027 }),
  ].join("\n");
  const p = parseTeamBoxCsv(csv, 2027);
  const c = checkCompleteness(p.rows, 0, TEAM_BOX_DATASETS.nba, 2027, LATER);
  assert.equal(c.status, "incomplete");
  assert.match(c.findings.join(), /still be in play/);
  assert.deepEqual(blockingFaults(c, p.rowsRead), []);
});

void test("blocking faults: no rows and over 1% rejected", () => {
  const empty = checkCompleteness([], 0, TEAM_BOX_DATASETS.nba, 2025, LATER);
  assert.deepEqual(blockingFaults(empty, 0), ["no rows"]);
  const csv = [HEADER, ...game("1", "10", "20", 70, 60)].join("\n");
  const p = parseTeamBoxCsv(csv, 2025);
  const c = checkCompleteness(p.rows, 1, TEAM_BOX_DATASETS.ncaam, 2025, LATER);
  assert.deepEqual(blockingFaults(c, 3), ["more than 1% of rows rejected"]);
});

void test("planInsert: new keys insert, same hash is unchanged, a different hash is revised (stored as a correction, not overwritten)", () => {
  const csv = [HEADER, ...game("1", "10", "20", 70, 60), ...game("2", "10", "20", 50, 40)].join(
    "\n",
  );
  const rows = parseTeamBoxCsv(csv, 2025).rows;
  const stored = new Map<string, string>([
    ["1:10", rows[0]?.contentHash ?? ""],
    ["1:20", "different"],
  ]);
  const plan = planInsert(rows, stored);
  assert.equal(plan.unchanged, 1);
  assert.deepEqual(
    plan.revised.map((r) => `${r.providerGameId}:${r.providerTeamId}`),
    ["1:20"],
  );
  assert.deepEqual(
    plan.insert.map((r) => `${r.providerGameId}:${r.providerTeamId}`),
    ["2:10", "2:20"],
  );
});

void test("planInsert: a correction already stored is the latest copy, so a re-read counts it unchanged", () => {
  const csv = [HEADER, ...game("1", "10", "20", 70, 60)].join("\n");
  const rows = parseTeamBoxCsv(csv, 2025).rows;
  // storedHashes gives each key its latest copy: here the stored correction.
  const latest = new Map<string, string>(
    rows.map((r) => [`${r.providerGameId}:${r.providerTeamId}`, r.contentHash] as const),
  );
  const plan = planInsert(rows, latest);
  assert.equal(plan.unchanged, 2);
  assert.equal(plan.revised.length, 0);
  assert.equal(plan.insert.length, 0);
});

void test("every dataset's source may be dry-run and stored", async () => {
  const { assertProfile, assertUse } = await import("../data-sources/registry.ts");
  for (const d of Object.values(TEAM_BOX_DATASETS)) {
    assert.equal(assertProfile(d.sourceId).id, d.sourceId);
    assert.equal(assertUse(d.sourceId, "ingest_store").id, d.sourceId);
  }
});

void test("WNBA: per-season game counts, the Commissioner's Cup from 2021, and no check where the league fixed none", () => {
  const d = TEAM_BOX_DATASETS.wnba;
  assert.equal(d.regularSeasonGames(2018), 34);
  assert.equal(d.regularSeasonGames(2020), null);
  assert.equal(d.regularSeasonGames(2025), 44);
  assert.equal(d.regularSeasonGames(2010), null);
  const lines = (season: number) => [
    ...series("10", "20", 22, 1, season),
    ...series("30", "40", 22, 1000, season),
    // Commissioner's Cup final between 10 and 30.
    ...game("5000", "10", "30", 80, 75, { season }),
  ];
  // 2021: 32 games expected, so 22 or 23 a team is short.
  const short = checkCompleteness(
    parseTeamBoxCsv([HEADER, ...lines(2021)].join("\n"), 2021).rows,
    0,
    d,
    2021,
    LATER,
  );
  assert.match(short.findings.join(), /expected 32 \(33 for the two cup finalists\)/);
  // 2020 has no fixed count: the same shape is complete.
  const bubble = checkCompleteness(
    parseTeamBoxCsv([HEADER, ...lines(2020)].join("\n"), 2020).rows,
    0,
    d,
    2020,
    LATER,
  );
  assert.equal(bubble.status, "complete", bubble.findings.join());
});

void test("college: a finished season with too few league teams is flagged as thin coverage", () => {
  const csv = [HEADER, ...series("10", "20", 12, 1)].join("\n");
  for (const d of [TEAM_BOX_DATASETS.ncaam, TEAM_BOX_DATASETS.ncaaw]) {
    const c = checkCompleteness(parseTeamBoxCsv(csv, 2025).rows, 0, d, 2025, LATER);
    assert.equal(c.status, "incomplete");
    assert.match(c.findings.join(), /only 2 teams .* coverage is thin/);
    assert.deepEqual(blockingFaults(c, 24), []);
  }
});

void test("csvRecords keeps a quoted line break inside its field and reports each record's first line", () => {
  const text = 'a,b\r\n1,"two\nlines"\n\n3,x\n';
  assert.deepEqual(csvRecords(text), [
    { line: 1, fields: ["a", "b"] },
    { line: 2, fields: ["1", "two\nlines"] },
    { line: 5, fields: ["3", "x"] },
  ]);
});

void test("a row whose quoted field holds a line break parses whole", () => {
  const broken = row({
    game: "1",
    team: "10",
    opp: "20",
    ha: "home",
    score: 70,
    oppScore: 60,
  }).replace('"Team, 10"', '"Team,\n10"');
  const csv = [
    HEADER,
    broken,
    row({ game: "1", team: "20", opp: "10", ha: "away", score: 60, oppScore: 70 }),
  ].join("\n");
  const p = parseTeamBoxCsv(csv, 2025);
  assert.equal(p.rowsRead, 2);
  assert.deepEqual(p.rejected, []);
  assert.equal(p.rows.length, 2);
});
