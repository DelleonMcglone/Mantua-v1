import assert from "node:assert/strict";
import { test } from "node:test";

import { registryLeague, type RegistryLeague } from "./registry.ts";
import {
  divisionsPath,
  rankingPath,
  parseDivisions,
  parseRanking,
  parseStandings,
  runStandingsSync,
  standingApplies,
  standingsPath,
  teamStanding,
  withDivisions,
  withRanking,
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
  assert.equal(saved.length, 14);

  const one = await runStandingsSync(
    { read: (l) => Promise.resolve(table(l.leagueId)) },
    { save: () => Promise.resolve() },
    "epl",
  );
  assert.deepEqual(Object.keys(one.stored), ["epl"]);
});

const lineRow = (rank: number, team: string, abbreviation: string) => ({
  rank,
  team,
  abbreviation,
  record: "17-8",
  played: 25,
  wins: 17,
  losses: 8,
  ties: null,
  otLosses: null,
  points: null,
  pct: ".680",
  gamesBehind: "-",
  diff: "+216",
  streak: "W5",
});

void test("a team's line: by name, by a unique abbreviation, with no place for college and no group for a single table", () => {
  const nba: LeagueStandings = {
    leagueId: "nba",
    season: "2026-27",
    fetchedAt: 5,
    groups: [
      {
        name: "Eastern Conference",
        rows: [lineRow(1, "Philadelphia 76ers", "PHI"), lineRow(2, "Boston Celtics", "BOS")],
      },
      { name: "Western Conference", rows: [lineRow(1, "Denver Nuggets", "DEN")] },
    ],
  };
  assert.deepEqual(teamStanding(nba, { name: " boston  celtics", abbreviation: null }), {
    place: 2,
    of: 2,
    group: "Eastern Conference",
    record: "17-8",
    points: null,
    season: "2026-27",
    updatedAt: 5,
  });
  assert.equal(teamStanding(nba, { name: "Nuggets", abbreviation: "den" })?.place, 1);
  assert.equal(teamStanding(nba, { name: "Seattle SuperSonics", abbreviation: "SEA" }), null);

  const college: LeagueStandings = {
    ...nba,
    leagueId: "ncaam",
    groups: [
      { name: "Big Ten Conference", rows: [lineRow(1, "Miami RedHawks", "MIA")] },
      { name: "ACC", rows: [lineRow(1, "Miami Hurricanes", "MIA")] },
    ],
  };
  // The abbreviation is shared, so it cannot pick a team.
  assert.equal(teamStanding(college, { name: "Miami", abbreviation: "MIA" }), null);
  const canes = teamStanding(college, { name: "Miami Hurricanes", abbreviation: "MIA" });
  assert.deepEqual([canes?.place, canes?.group], [null, "ACC"]);

  const epl: LeagueStandings = {
    ...nba,
    leagueId: "epl",
    groups: [nba.groups[0] ?? { name: "", rows: [] }],
  };
  assert.equal(teamStanding(epl, { name: "Boston Celtics", abbreviation: null })?.group, null);
});

void test("a table is quoted only for a game still to finish, inside the season the table is for, while it is fresh", () => {
  const day = 86_400_000;
  const now = 100 * day;
  const table = { season: "2026-27", fetchedAt: now - day };
  const season = { label: "2026-27", startsAt: 10 * day, endsAt: 300 * day };
  const game = { startsAt: now + day, status: "scheduled" };
  assert.equal(standingApplies(table, game, season, now), true);
  assert.equal(standingApplies(table, { ...game, status: "in_progress" }, season, now), true);
  assert.equal(standingApplies(table, { ...game, status: "final" }, season, now), false);
  assert.equal(standingApplies({ ...table, fetchedAt: now - 4 * day }, game, season, now), false);
  // Between seasons: the league's row moved on, the table has not.
  assert.equal(standingApplies(table, game, { ...season, label: "2027-28" }, now), false);
  assert.equal(standingApplies(table, { ...game, startsAt: 301 * day }, season, now), false);
  assert.equal(standingApplies(table, game, { ...season, endsAt: null }, now), false);
  assert.equal(standingApplies(table, game, null, now), false);
});

const conference = (name: string, teams: [string, string, number][]) => ({
  name,
  standings: {
    seasonDisplayName: "2026-27",
    entries: teams.map(([team, abbr, seed]) =>
      entry(team, abbr, [
        stat("wins", "10", 10),
        stat("losses", "5", 5),
        stat("playoffSeed", String(seed), seed),
      ]),
    ),
  },
});
const division = (name: string, teams: [string, string][]) => ({
  name,
  standings: {
    entries: teams.map(([team, behind]) =>
      entry(team, team.slice(0, 3), [stat("gamesBehind", behind), stat("gamesBehind", "99")]),
    ),
  },
});
const nbaTables = (): LeagueStandings => {
  const parsed = parseStandings(
    {
      children: [
        conference("Eastern Conference", [
          ["New York Knicks", "NY", 1],
          ["Detroit Pistons", "DET", 2],
          ["Boston Celtics", "BOS", 3],
        ]),
        conference("Western Conference", [
          ["Denver Nuggets", "DEN", 1],
          ["Los Angeles Lakers", "LAL", 2],
        ]),
      ],
    },
    league("nba"),
    1,
  );
  if (!parsed) throw new Error("no tables");
  return parsed;
};
const nbaDivisions = (west = true) => ({
  name: "National Basketball Association",
  children: [
    {
      name: "Eastern Conference",
      children: [
        division("Atlantic", [
          ["Boston Celtics", "2"],
          ["New York Knicks", "-"],
        ]),
        division("Central", [["Detroit Pistons", "-"]]),
      ],
    },
    {
      name: "Western Conference",
      children: [
        division("Northwest", [["Denver Nuggets", "-"]]),
        ...(west ? [division("Pacific", [["Los Angeles Lakers", "-"]])] : []),
      ],
    },
  ],
});

void test("the division feed gives each team its division and games behind its leader", () => {
  const divisions = parseDivisions(nbaDivisions());
  assert.equal(divisions.size, 5);
  assert.deepEqual(divisions.get("Boston Celtics"), { division: "Atlantic", gamesBehind: "2" });
  assert.deepEqual(divisions.get("Denver Nuggets"), { division: "Northwest", gamesBehind: "-" });
  const tables = withDivisions(nbaTables(), divisions);
  assert.deepEqual(
    tables.groups[0]?.rows.map((r) => [r.rank, r.team, r.division, r.divisionGamesBehind]),
    [
      [1, "New York Knicks", "Atlantic", "-"],
      [2, "Detroit Pistons", "Central", "-"],
      [3, "Boston Celtics", "Atlantic", "2"],
    ],
  );
  assert.equal(divisionsPath(league("nba")), "/apis/v2/sports/basketball/nba/standings?level=3");
});

void test("a table directly under the league is a conference, not a division", () => {
  const flat = { children: [division("Eastern Conference", [["Atlanta Dream", "-"]])] };
  assert.equal(parseDivisions(flat).size, 0);
  assert.equal(parseDivisions(null).size, 0);
});

void test("divisions are all or nothing: a team without one leaves the tables as they were", () => {
  const tables = nbaTables();
  assert.equal(withDivisions(tables, parseDivisions(nbaDivisions(false))), tables);
  // One division for a whole conference is not a split either.
  const one = new Map(
    tables.groups.flatMap((g) =>
      g.rows.map((r) => [r.team, { division: g.name, gamesBehind: null }]),
    ),
  );
  assert.equal(withDivisions(tables, one), tables);
});

void test("a league with divisions stored without them is named in the run", async () => {
  const saved: LeagueStandings[] = [];
  const run = await runStandingsSync(
    { read: () => Promise.resolve(nbaTables()) },
    { save: (s) => Promise.resolve(void saved.push(s)) },
    "nba",
  );
  assert.deepEqual(run.noDivisions, ["nba"]);
  assert.deepEqual(run.stored, { nba: 5 });
  const withThem = await runStandingsSync(
    { read: () => Promise.resolve(withDivisions(nbaTables(), parseDivisions(nbaDivisions()))) },
    { save: () => Promise.resolve() },
    "nba",
  );
  assert.deepEqual(withThem.noDivisions, []);
});

const pollEntry = (
  current: unknown,
  location: string,
  name: string,
  record: string,
  previous = 0,
) => ({
  current,
  previous,
  recordSummary: record,
  team: { location, name, abbreviation: location.slice(0, 3).toUpperCase() },
});
const polls = {
  rankings: [
    { name: "Empty Poll", ranks: [] },
    {
      name: "AP Top 25",
      shortName: "AP Poll",
      occurrence: { displayValue: "Week 6" },
      ranks: [
        pollEntry(2, "Purdue", "Boilermakers", "9-1", 4),
        pollEntry(1, "Houston", "Cougars", "10-0", 1),
        pollEntry(26, "Also", "Receiving", "8-2"),
        pollEntry(2, "Tied", "Second", "8-2"),
        pollEntry(1, "Houston", "Cougars", "10-0", 1),
        pollEntry("x", "Bad", "Place", "8-2"),
      ],
    },
    { name: "Coaches Poll", ranks: [pollEntry(1, "Other", "Poll", "1-0")] },
  ],
};

void test("the feed's first poll becomes a table named with its week, places 1 to 25 in order", () => {
  const ranking = parseRanking(polls);
  assert.equal(ranking?.name, "AP Top 25 (Week 6)");
  assert.equal(ranking.kind, "ranking");
  assert.deepEqual(
    ranking.rows.map((r) => [r.rank, r.team, r.record, r.wins, r.losses, r.previousRank]),
    [
      [1, "Houston Cougars", "10-0", 10, 0, 1],
      [2, "Purdue Boilermakers", "9-1", 9, 1, 4],
      [2, "Tied Second", "8-2", 8, 2, null],
    ],
  );
  // Never ranked before: no earlier place. Nothing a poll gives is a chance.
  assert.equal(
    parseRanking({ rankings: [{ name: "P", ranks: [pollEntry(3, "A", "B", "1-0")] }] })?.rows[0]
      ?.previousRank,
    null,
  );
  assert.equal(ranking.rows[0]?.pct, null);
  assert.equal(parseRanking({ rankings: [] }), null);
  assert.equal(parseRanking(null), null);
  assert.equal(
    rankingPath(league("ncaam")),
    "/apis/site/v2/sports/basketball/mens-college-basketball/rankings",
  );
});

void test("the poll goes first, replaces an earlier one, and never counts as a team's table", () => {
  const conference: LeagueStandings = {
    leagueId: "ncaam",
    season: "2026-27",
    fetchedAt: 1,
    groups: [
      { name: "Big Ten Conference", rows: [lineRow(1, "Purdue Boilermakers", "PUR")] },
      { name: "Big 12 Conference", rows: [lineRow(1, "Houston Cougars", "HOU")] },
    ],
  };
  const ranking = parseRanking(polls);
  assert.ok(ranking);
  const once = withRanking(conference, ranking);
  const twice = withRanking(once, { ...ranking, name: "AP Top 25 (Week 7)" });
  assert.deepEqual(
    twice.groups.map((g) => g.name),
    ["AP Top 25 (Week 7)", "Big Ten Conference", "Big 12 Conference"],
  );
  // Purdue is in the poll and in its conference: its line is the conference's.
  const line = teamStanding(once, { name: "Purdue Boilermakers", abbreviation: "PUR" });
  assert.equal(line?.group, "Big Ten Conference");
  assert.equal(line.of, 1);
});

void test("a college league stored without its poll is named in the run", async () => {
  const table = (ranked: boolean): LeagueStandings => ({
    leagueId: "ncaam",
    season: "2026-27",
    fetchedAt: 1,
    groups: [
      ...(ranked ? [{ name: "AP Top 25", kind: "ranking" as const, rows: [] }] : []),
      { name: "Big Ten Conference", rows: [lineRow(1, "Purdue Boilermakers", "PUR")] },
    ],
  });
  const store = { save: () => Promise.resolve() };
  const without = await runStandingsSync(
    { read: () => Promise.resolve(table(false)) },
    store,
    "ncaam",
  );
  assert.deepEqual(without.noRanking, ["ncaam"]);
  const withIt = await runStandingsSync(
    { read: () => Promise.resolve(table(true)) },
    store,
    "ncaam",
  );
  assert.deepEqual(withIt.noRanking, []);
  // A league with no poll is never named.
  const nba = await runStandingsSync(
    { read: () => Promise.resolve({ ...table(false), leagueId: "nba" }) },
    store,
    "nba",
  );
  assert.deepEqual(nba.noRanking, []);
});

void test("a ranked team's line carries its place in the poll and the poll's name; an unranked one carries none", () => {
  const stored: LeagueStandings = {
    leagueId: "ncaam",
    season: "2026-27",
    fetchedAt: 1,
    groups: [
      {
        name: "AP Top 25 (Week 6)",
        kind: "ranking",
        rows: [lineRow(1, "Houston Cougars", "HOU"), lineRow(6, "Purdue Boilermakers", "PUR")],
      },
      {
        name: "Big Ten Conference",
        rows: [lineRow(1, "Purdue Boilermakers", "PUR"), lineRow(2, "Indiana Hoosiers", "IU")],
      },
      { name: "Big 12 Conference", rows: [lineRow(1, "Houston Cougars", "HOU")] },
    ],
  };
  const purdue = teamStanding(stored, { name: "Purdue Boilermakers", abbreviation: "PUR" });
  assert.deepEqual(purdue?.ranking, { place: 6, poll: "AP Top 25 (Week 6)" });
  assert.equal(purdue.group, "Big Ten Conference");
  const indiana = teamStanding(stored, { name: "Indiana Hoosiers", abbreviation: "IU" });
  assert.equal(indiana?.group, "Big Ten Conference");
  assert.equal("ranking" in indiana, false);
  // A league with no poll never has one.
  const nba = teamStanding(
    { ...stored, leagueId: "nba", groups: stored.groups.slice(1) },
    { name: "Indiana Hoosiers", abbreviation: "IU" },
  );
  assert.equal("ranking" in (nba ?? {}), false);
});

void test("a ranked team's record in the poll is its current one from its conference table", () => {
  const poll = parseRanking(polls);
  assert.ok(poll);
  const conference: LeagueStandings = {
    leagueId: "ncaam",
    season: "2026-27",
    fetchedAt: 1,
    groups: [
      {
        name: "Big 12 Conference",
        rows: [
          {
            ...lineRow(1, "Houston Cougars", "HOU"),
            record: "11-1",
            wins: 11,
            losses: 1,
            played: 12,
          },
        ],
      },
      { name: "Big Ten Conference", rows: [lineRow(1, "Somebody Else", "SE")] },
    ],
  };
  const [first] = withRanking(conference, poll).groups;
  assert.ok(first);
  const byTeam = new Map(first.rows.map((r) => [r.team, r]));
  // Houston has played since the poll: 10-0 there, 11-1 now.
  const houston = byTeam.get("Houston Cougars");
  assert.deepEqual(
    [
      houston?.rank,
      houston?.record,
      houston?.wins,
      houston?.losses,
      houston?.played,
      houston?.previousRank,
    ],
    [1, "11-1", 11, 1, 12, 1],
  );
  // Still a poll row: nothing a conference table adds beyond the record.
  assert.equal(houston?.pct, null);
  assert.equal(houston.gamesBehind, null);
  // Purdue is in no conference table here: the poll's own record stays.
  assert.equal(byTeam.get("Purdue Boilermakers")?.record, "9-1");
  // A name in two tables is not trusted.
  const twice = {
    ...conference,
    groups: [...conference.groups, { name: "Other", rows: [lineRow(1, "Houston Cougars", "HOU")] }],
  };
  const again = withRanking(twice, poll).groups[0]?.rows.find((r) => r.team === "Houston Cougars");
  assert.equal(again?.record, "10-0");
});
