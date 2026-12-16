import assert from "node:assert/strict";
import { test } from "node:test";

import { assertProfile, assertUse } from "../data-sources/registry.ts";
import { TEAM_BOX_DATASETS, checkCompleteness, parseOpenfootballJson } from "./team-box.ts";

// Constructed matches in football.json's shape (read 2026-12-15).
const file = (matches: unknown[]): string => JSON.stringify({ name: "Test League", matches });
const LATER = new Date("2026-12-15T00:00:00Z");

void test("a match becomes a home row (team1) and an away row, scored at full time", () => {
  const p = parseOpenfootballJson(
    file([
      {
        round: "Finals, Round of 16",
        date: "2025-03-11",
        time: "21:00",
        team1: "Liverpool FC (ENG)",
        team2: "Paris Saint-Germain FC (FRA)",
        score: { ht: [0, 1], ft: [0, 1], et: [0, 1], p: [1, 4] },
      },
    ]),
    2024,
  );
  assert.deepEqual(p.rejected, []);
  const home = p.rows.at(0);
  const away = p.rows.at(1);
  assert.ok(home && away);
  assert.equal(home.isHome, true);
  assert.equal(home.providerTeamId, "Liverpool FC (ENG)");
  assert.equal(home.providerOpponentId, "Paris Saint-Germain FC (FRA)");
  assert.equal(home.teamScore, 0);
  assert.equal(away.teamScore, 1);
  assert.equal(home.seasonType, "postseason");
  assert.equal(home.stats["penalties_for"], 1);
  assert.equal(away.stats["penalties_for"], 4);
  assert.equal(home.stats["half_time_against"], 1);
  assert.equal(home.stats["local_kickoff_minutes"], 21 * 60);
  assert.equal(home.startTimeKnown, false);
  assert.equal(home.providerGameId, away.providerGameId);
  assert.ok(home.providerGameId.length <= 32);
});

void test("a bare pair is a full-time score; no score is unplayed; a bad score is rejected", () => {
  const p = parseOpenfootballJson(
    file([
      {
        round: "Matchday 1",
        date: "2025-08-16",
        team1: "Aston Villa FC",
        team2: "Newcastle United FC",
        score: [0, 0],
      },
      { round: "Matchday 38", date: "2026-05-24", team1: "A", team2: "B" },
      { round: "Matchday 38", date: "2026-05-24", team1: "C", team2: "D", score: {} },
      { round: "Matchday 1", date: "2025-08-17", team1: "E", team2: "F", score: { ht: [1, 0] } },
    ]),
    2025,
  );
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows.at(0)?.teamScore, 0);
  assert.equal(p.rows.at(0)?.stats["half_time_for"], null);
  assert.equal(p.skipped, 2);
  assert.equal(p.rowsRead, 2);
  assert.deepEqual(
    p.rejected.map((r) => r.reason),
    ["full-time score missing or not two whole numbers"],
  );
});

void test("team names past 32 characters are shortened with a hash, the same each time", () => {
  const long = "A Very Long Football Club Name Indeed FC";
  const p = parseOpenfootballJson(
    file([
      { round: "Matchday 1", date: "2025-08-16", team1: long, team2: "B", score: { ft: [1, 0] } },
    ]),
    2025,
  );
  const id = p.rows.at(0)?.providerTeamId ?? "";
  assert.equal(id.length, 32);
  assert.ok(id.startsWith(long.slice(0, 23)));
  assert.equal(
    parseOpenfootballJson(
      file([{ round: "x", date: "2025-08-16", team1: long, team2: "B", score: { ft: [1, 0] } }]),
      2025,
    ).rows.at(0)?.providerTeamId,
    id,
  );
});

void test("a double round robin expects 2 x (teams - 1) games each; unscored matches leave it incomplete", () => {
  // Eleven teams: 20 games each, over the 10-game floor.
  const teams = "ABCDEFGHIJK".split("");
  const matches: unknown[] = [];
  let day = 0;
  for (const h of teams)
    for (const a of teams)
      if (h !== a) {
        const date = new Date(Date.UTC(2025, 7, 1) + day++ * 86_400_000).toISOString().slice(0, 10);
        matches.push({ round: "Matchday", date, team1: h, team2: a, score: { ft: [1, 1] } });
      }
  const dataset = TEAM_BOX_DATASETS.epl;
  const full = parseOpenfootballJson(file(matches), 2025);
  const fc = checkCompleteness(full.rows, 0, dataset, 2025, LATER);
  assert.deepEqual(fc.regularGamesPerTeam, { min: 20, max: 20, teams: 11 });
  assert.equal(fc.status, "complete", fc.findings.join());
  // One match dropped: two teams on 19 of the 20 expected.
  const short = parseOpenfootballJson(file(matches.slice(1)), 2025);
  assert.match(
    checkCompleteness(short.rows, 0, dataset, 2025, LATER).findings.join(),
    /games per team 19 to 20, expected 20/,
  );
  const partial = parseOpenfootballJson(
    file([...matches, { round: "Matchday", date: "2026-05-01", team1: "A", team2: "B" }]),
    2025,
  );
  const c = checkCompleteness(partial.rows, 0, dataset, 2025, LATER, partial.skipped);
  assert.equal(c.status, "incomplete");
  assert.match(c.findings.join(), /1 matches without a score/);
});

void test("OD-12: the big five may be stored, and since its extension Liga MX, the Champions League, the Europa League and MLS too", () => {
  assert.equal(assertUse("openfootball", "ingest_store").id, "openfootball");
  assert.equal(TEAM_BOX_DATASETS.epl.sourceId, "openfootball");
  for (const l of ["ligamx", "ucl", "uel", "mls"] as const) {
    assert.equal(TEAM_BOX_DATASETS[l].sourceId, "openfootball-other");
  }
  assert.equal(assertProfile("openfootball-other").id, "openfootball-other");
  assert.equal(assertUse("openfootball-other", "ingest_store").id, "openfootball-other");
});
