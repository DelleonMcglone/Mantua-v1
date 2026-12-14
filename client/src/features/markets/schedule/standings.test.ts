import assert from "node:assert/strict";
import { test } from "node:test";

import {
  columnsFor,
  filledColumns,
  findTeams,
  SEARCH_MAX_TEAMS,
  updatedLine,
  type StandingsRow,
} from "./standings.ts";

const row = (over: Partial<StandingsRow> = {}): StandingsRow => ({
  rank: 1,
  team: "Arsenal",
  abbreviation: "ARS",
  record: "10-4-1",
  played: 15,
  wins: 10,
  losses: 1,
  ties: 4,
  otLosses: null,
  points: 34,
  pct: null,
  gamesBehind: null,
  diff: "+13",
  streak: null,
  ...over,
});

void test("each sport has its own columns", () => {
  assert.deepEqual(
    columnsFor("soccer").map((c) => c.label),
    ["P", "W", "D", "L", "GD", "Pts"],
  );
  assert.deepEqual(
    columnsFor("hockey").map((c) => c.label),
    ["GP", "W", "L", "OTL", "Pts"],
  );
  for (const sport of ["basketball", "baseball", "football"]) {
    assert.deepEqual(
      columnsFor(sport).map((c) => c.label),
      ["W", "L", "Pct", "GB", "Strk"],
    );
  }
});

void test("cells show the stored figures and stay blank where there is none", () => {
  assert.deepEqual(
    columnsFor("soccer").map((c) => c.cell(row())),
    ["15", "10", "4", "1", "+13", "34"],
  );
  const nba = row({ pct: ".680", gamesBehind: "0.5", streak: "W5", wins: 17, losses: 8 });
  assert.deepEqual(
    columnsFor("basketball").map((c) => c.cell(nba)),
    ["17", "8", ".680", "0.5", "W5"],
  );
  assert.equal(columnsFor("hockey")[3]?.cell(row()), "");
});

void test("a column with no value anywhere is left out", () => {
  const college = [
    { name: "American", rows: [row({ pct: null, gamesBehind: "-", streak: "W4" })] },
  ];
  assert.deepEqual(
    filledColumns(columnsFor("football"), college).map((c) => c.label),
    ["W", "L", "GB", "Strk"],
  );
  assert.deepEqual(filledColumns(columnsFor("football"), []), []);
});

void test("the updated line gives the day, and nothing for a bad date", () => {
  assert.equal(updatedLine("2026-12-13T15:15:00.000Z", "en-US"), "Updated Dec 13");
  assert.equal(updatedLine("nope"), "");
});

test("a search finds teams in every table, each under its own table and place", () => {
  const groups = [
    {
      name: "ACC",
      rows: [
        row({ rank: 1, team: "Duke Blue Devils", abbreviation: "DUKE" }),
        row({ rank: 2, team: "North Carolina Tar Heels", abbreviation: "UNC" }),
      ],
    },
    {
      name: "Big South",
      rows: [
        row({ rank: 1, team: "High Point Panthers", abbreviation: "HP" }),
        row({ rank: 4, team: "UNC Asheville Bulldogs", abbreviation: "UNCA" }),
      ],
    },
  ];
  const found = findTeams(groups, "unc");
  assert.deepEqual(
    found.groups.map((g) => [g.name, g.rows.map((r) => `${String(r.rank)} ${r.team}`)]),
    [
      ["ACC", ["2 North Carolina Tar Heels"]],
      ["Big South", ["4 UNC Asheville Bulldogs"]],
    ],
  );
  assert.equal(found.count, 2);
  assert.equal(found.more, false);
  // Every word must fit the same team; accents and case do not matter.
  assert.equal(findTeams(groups, "north pan").count, 0);
  assert.equal(findTeams(groups, "  BLUE dév ").count, 1);
  assert.deepEqual(findTeams(groups, "  "), { groups: [], count: 0, more: false });
});

test("a search that finds too many teams is cut and says so", () => {
  const rows = Array.from({ length: SEARCH_MAX_TEAMS + 5 }, (_, i) =>
    row({ rank: i + 1, team: `State ${String(i)}`, abbreviation: `S${String(i)}` }),
  );
  const found = findTeams([{ name: "All", rows }], "state");
  assert.equal(found.count, SEARCH_MAX_TEAMS);
  assert.equal(found.more, true);
});
