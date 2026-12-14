import assert from "node:assert/strict";
import { test } from "node:test";

import { registryLeague, type RegistryLeague } from "./registry.ts";
import {
  parseStandings,
  runStandingsSync,
  standingsPath,
  type LeagueStandings,
} from "./standings.ts";

const league = (id: string): RegistryLeague => {
  const l = registryLeague(id);
  if (!l) throw new Error(id);
  return l;
};

const stat = (name: string, displayValue: string, value?: number) => ({
  name,
  displayValue,
  ...(value !== undefined ? { value } : {}),
});
const entry = (name: string, abbreviation: string, stats: unknown[]) => ({
  team: { displayName: name, abbreviation },
  stats,
});

void test("a conference table is ordered by the feed's seed and keeps the reader's columns", () => {
  const payload = {
    season: { displayName: "2026-27" },
    children: [
      {
        name: "Eastern Conference",
        standings: {
          seasonDisplayName: "2026-27",
          entries: [
            entry("Milwaukee Bucks", "MIL", [
              stat("wins", "5", 5),
              stat("losses", "21", 21),
              stat("playoffSeed", "2", 2),
              stat("winPercent", ".192", 0.192),
              stat("gamesBehind", "13", 13),
              stat("pointDifferential", "-272", -272),
              stat("points", "-8.0", -8),
              stat("streak", "L3", -3),
              stat("overall", "5-21"),
            ]),
            entry("Boston Celtics", "BOS", [
              stat("wins", "17", 17),
              stat("losses", "8", 8),
              stat("playoffSeed", "1", 1),
              stat("winPercent", ".680", 0.68),
              stat("gamesBehind", "-", 0),
              stat("pointDifferential", "+216", 216),
              stat("streak", "W5", 5),
              stat("playoffPercent", "99.0%", 99),
              stat("overall", "17-8"),
            ]),
          ],
        },
      },
    ],
  };
  const out = parseStandings(payload, league("nba"), 123);
  assert.equal(out?.season, "2026-27");
  assert.equal(out.fetchedAt, 123);
  const rows = out.groups[0]?.rows ?? [];
  assert.deepEqual(
    rows.map((r) => [r.rank, r.team, r.record, r.played, r.pct, r.gamesBehind, r.diff, r.streak]),
    [
      [1, "Boston Celtics", "17-8", 25, ".680", "-", "+216", "W5"],
      [2, "Milwaukee Bucks", "5-21", 26, ".192", "13", "-272", "L3"],
    ],
  );
  // "points" is not league points in basketball, and the feed's playoff
  // odds never come through.
  assert.equal(rows[1]?.points, null);
  assert.equal(/percent|prob|odds|99/i.test(JSON.stringify(out)), false);
});

void test("soccer and hockey tables carry points, draws and overtime losses", () => {
  const epl = parseStandings(
    {
      children: [
        {
          name: "2026-27 English Premier League",
          standings: {
            seasonDisplayName: "2026-27 English Premier League",
            entries: [
              entry("Manchester City", "MNC", [
                stat("gamesPlayed", "15", 15),
                stat("wins", "8", 8),
                stat("ties", "4", 4),
                stat("losses", "3", 3),
                stat("points", "28", 28),
                stat("pointDifferential", "+10", 10),
                stat("rank", "2", 2),
                stat("overall", "8-4-3"),
              ]),
              entry("Arsenal", "ARS", [
                stat("gamesPlayed", "15", 15),
                stat("wins", "10", 10),
                stat("ties", "4", 4),
                stat("losses", "1", 1),
                stat("points", "34", 34),
                stat("pointDifferential", "+13", 13),
                stat("rank", "1", 1),
                stat("overall", "10-4-1"),
              ]),
            ],
          },
        },
      ],
    },
    league("epl"),
    0,
  );
  const top = epl?.groups[0]?.rows[0];
  // The soccer record is W-D-L: losses come from the stat, not the record.
  assert.deepEqual(
    [top?.team, top?.played, top?.wins, top?.ties, top?.losses, top?.points, top?.diff],
    ["Arsenal", 15, 10, 4, 1, 34, "+13"],
  );
  const nhl = parseStandings(
    {
      children: [
        {
          name: "Eastern Conference",
          standings: {
            entries: [
              entry("Carolina Hurricanes", "CAR", [
                stat("otLosses", "3", 3),
                stat("gamesPlayed", "32", 32),
                stat("losses", "4", 4),
                stat("points", "53", 53),
                stat("wins", "25", 25),
                stat("overall", "25-4-3, 53 PTS"),
              ]),
            ],
          },
        },
      ],
    },
    league("nhl"),
    0,
  );
  const car = nhl?.groups[0]?.rows[0];
  assert.deepEqual([car?.wins, car?.losses, car?.otLosses, car?.points], [25, 4, 3, 53]);
});

void test("college: losses come from the record, splits are ignored, and one shared seed falls back to share of wins", () => {
  const team = (name: string, record: string, wins: number, homeWins: number) =>
    entry(name, name.slice(0, 3), [
      stat("playoffSeed", "1", 1),
      stat("wins", String(wins), wins),
      stat("overall", record),
      // The home split repeats the stat names after the overall block.
      stat("wins", String(homeWins), homeWins),
      stat("Home", `${String(homeWins)}-0`),
    ]);
  const out = parseStandings(
    {
      name: "FBS",
      season: { displayName: "2026" },
      children: [
        {
          name: "American Conference",
          standings: {
            entries: [
              team("Charlotte 49ers", "1-11", 1, 1),
              team("UTSA Roadrunners", "11-2", 11, 7),
            ],
          },
        },
        { name: "Empty Conference", standings: { entries: [] } },
      ],
    },
    league("ncaaf"),
    0,
  );
  assert.equal(out?.season, "2026");
  assert.equal(out.groups.length, 1);
  assert.deepEqual(
    out.groups[0]?.rows.map((r) => [r.rank, r.team, r.wins, r.losses, r.played]),
    [
      [1, "UTSA Roadrunners", 11, 2, 13],
      [2, "Charlotte 49ers", 1, 11, 12],
    ],
  );
});

void test("a payload with no table is null, and odd input never throws", () => {
  for (const bad of [null, 5, "x", [], {}, { children: [{ standings: { entries: [{}] } }] }]) {
    assert.equal(parseStandings(bad, league("nba"), 0), null);
  }
});

void test("the path is the league's own, on the standings API", () => {
  assert.equal(standingsPath(league("epl")), "/apis/v2/sports/soccer/eng.1/standings");
});

void test("the pass stores what answers, and a failure or an empty table leaves the rest alone", async () => {
  const saved: string[] = [];
  const table = (leagueId: string): LeagueStandings => ({
    leagueId,
    season: "2026",
    fetchedAt: 0,
    groups: [{ name: "All", rows: [] }],
  });
  const run = await runStandingsSync(
    {
      read: (l) => {
        if (l.leagueId === "nhl") return Promise.reject(new Error("feed down"));
        if (l.leagueId === "mlb") return Promise.resolve(null);
        return Promise.resolve(table(l.leagueId));
      },
    },
    {
      save: (s) => {
        saved.push(s.leagueId);
        return Promise.resolve();
      },
    },
  );
  assert.equal(saved.includes("nba"), true);
  assert.equal(saved.includes("nfl"), false);
  assert.equal(saved.includes("nhl"), false);
  assert.deepEqual(run.empty, ["mlb"]);
  assert.deepEqual(run.errors, { nhl: "feed down" });
  assert.equal(saved.length, 13);

  const one = await runStandingsSync(
    { read: (l) => Promise.resolve(table(l.leagueId)) },
    { save: () => Promise.resolve() },
    "epl",
  );
  assert.deepEqual(Object.keys(one.stored), ["epl"]);
});
