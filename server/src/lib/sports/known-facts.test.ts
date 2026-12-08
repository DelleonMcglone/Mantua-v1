import assert from "node:assert/strict";
import { test } from "node:test";

import { depthChartUrl, parseDepthQuarterbacks } from "./espn-depth.ts";
import {
  H2H_LIVE_FROM_MS,
  headToHeadHistory,
  lineHistory,
  pricedInText,
  quarterbackRead,
  teamCodeOfKey,
  type LineObservation,
} from "./known-facts.ts";

const RAIDERS = { code: "LV", name: "Las Vegas Raiders" };
const BROWNS = { code: "CLE", name: "Cleveland Browns" };

function history(...args: Parameters<typeof headToHeadHistory>) {
  const h = headToHeadHistory(...args);
  if (h === null) throw new Error("expected a history");
  return h;
}

test("head-to-head: a relocated franchise keeps one history", () => {
  const h = history(RAIDERS, BROWNS, []);
  assert.equal(h.fromSeason, 1999);
  assert.equal(h.teamWins, 8);
  assert.equal(h.opponentWins, 7);
  assert.equal(h.meetings, 15);
  assert.match(h.text, /Since 1999, playoffs included: Las Vegas Raiders 8, Cleveland Browns 7/);
  assert.match(h.text, /in 15 meetings/);
  assert.match(h.text, /Nov 23, 2025: Browns 24-10 over the Raiders, at the Raiders/);
  assert.match(h.text, /Counts games played as the Oakland Raiders \(through 2019\)/);
});

test("head-to-head: the same record from the other side", () => {
  const h = history(BROWNS, RAIDERS, []);
  assert.equal(h.teamWins, 7);
  assert.equal(h.opponentWins, 8);
  assert.equal(h.last[0]?.teamAtHome, false);
  assert.equal(h.last[0]?.teamScore, 24);
});

test("head-to-head: this season's finals are added, earlier ones are not counted twice", () => {
  const h = history(RAIDERS, BROWNS, [
    {
      startsAt: new Date(H2H_LIVE_FROM_MS + 270 * 86_400_000),
      teamAtHome: false,
      teamScore: 27,
      opponentScore: 20,
    },
    {
      startsAt: new Date(H2H_LIVE_FROM_MS - 100 * 86_400_000),
      teamAtHome: true,
      teamScore: 10,
      opponentScore: 24,
    },
  ]);
  assert.equal(h.teamWins, 9);
  assert.equal(h.opponentWins, 7);
  assert.equal(h.meetings, 16);
  assert.equal(h.last[0]?.teamScore, 27);
  assert.match(h.text, /Raiders 27-20 over the Browns, at the Browns/);
});

test("head-to-head: two relocated franchises are both named", () => {
  const h = history(
    { code: "LA", name: "Los Angeles Rams" },
    { code: "LAC", name: "Los Angeles Chargers" },
    [],
  );
  assert.match(h.text, /the St\. Louis Rams \(through 2015\) and the San Diego Chargers/);
});

test("head-to-head: not an NFL franchise is null, never a guess", () => {
  assert.equal(headToHeadHistory({ code: null, name: "Arsenal" }, BROWNS, []), null);
  assert.equal(headToHeadHistory(BROWNS, BROWNS, []), null);
  assert.equal(teamCodeOfKey("nfl:LV"), "LV");
  assert.equal(teamCodeOfKey("epl:ARS"), null);
  assert.equal(teamCodeOfKey(null), null);
});

test("quarterbacks: the depth chart names the starter and the backup", () => {
  const q = quarterbackRead("Cleveland Browns", ["Shedeur Sanders", "Dillon Gabriel"], [], []);
  assert.equal(q.starter, "Shedeur Sanders");
  assert.equal(q.backup, "Dillon Gabriel");
  assert.equal(q.doubt, false);
  assert.equal(
    q.text,
    "Cleveland Browns: Shedeur Sanders starts (first on the depth chart) and is not on the injury report. Backup: Dillon Gabriel.",
  );
});

test("quarterbacks: a starter listed out makes the backup the expected starter", () => {
  const q = quarterbackRead(
    "Las Vegas Raiders",
    ["Geno Smith", "Kenny Pickett"],
    [],
    [
      {
        player: "Geno Smith",
        position: "QB",
        status: "out",
        reportedAt: "2026-11-27T15:00:00Z",
      },
    ],
  );
  assert.equal(q.status, "out");
  assert.equal(q.doubt, true);
  assert.match(q.text, /Geno Smith is first on the depth chart and is listed out since Nov 27\./);
  assert.match(q.text, /Kenny Pickett is the expected starter\./);
});

test("quarterbacks: questionable keeps the starter and names the backup", () => {
  const q = quarterbackRead(
    "Team",
    ["A. Starter Jr.", "B. Backup"],
    [],
    [{ player: "A. Starter", position: "QB", status: "questionable" }],
  );
  assert.equal(q.doubt, true);
  assert.match(q.text, /is listed questionable\. Backup: B\. Backup\./);
});

test("quarterbacks: without a depth chart the leading passer starts", () => {
  const q = quarterbackRead(
    "Team",
    null,
    [
      { name: "Third", passingVolume: null },
      { name: "Second", passingVolume: 40 },
      { name: "First", passingVolume: 310 },
    ],
    [],
  );
  assert.equal(q.starter, "First");
  assert.equal(q.backup, "Second");
  assert.equal(q.source, "season passing volume");
  assert.match(q.text, /the team's leading passer this season/);
});

test("quarterbacks: nothing to read says so", () => {
  const q = quarterbackRead("Team", null, [{ name: "Rookie", passingVolume: null }], []);
  assert.equal(q.starter, null);
  assert.equal(q.doubt, true);
  assert.match(q.text, /could not be read/);
});

const NAMES = { home: "Cleveland Browns", away: "Las Vegas Raiders" };
const obs = (iso: string, homeImpliedBps: number): LineObservation => ({
  observedAt: new Date(iso),
  homeImpliedBps,
  sportsbook: "DraftKings",
  rawHomeOdds: "-174",
  rawAwayOdds: "147",
  spread: "-3.5",
});
const NOW = Date.parse("2026-11-29T20:00:00Z");

function line(...args: Parameters<typeof lineHistory>) {
  const h = lineHistory(...args);
  if (h === null) throw new Error("expected a line history");
  return h;
}

test("line history: first to latest, for the analysed side", () => {
  const rows = [obs("2026-11-28T15:00:00Z", 6200), obs("2026-11-24T15:00:00Z", 6000)];
  const home = line(rows, "home", NAMES, [], NOW);
  assert.equal(home.movePoints, 2);
  assert.equal(
    home.text,
    "Sportsbook line (DraftKings, via ESPN): Cleveland Browns 60.0% when first recorded Nov 24, 62.0% now, +2.0 pts across 2 recorded lines. The line has moved toward Cleveland Browns.",
  );
  assert.equal(home.moneyline, "Cleveland Browns -174, Las Vegas Raiders +147 (DraftKings)");
  assert.equal(home.spread, "Cleveland Browns -3.5 (DraftKings)");
  const away = line(rows, "away", NAMES, [], NOW);
  assert.equal(away.movePoints, -2);
  assert.match(
    away.text,
    /Las Vegas Raiders 40\.0% when first recorded Nov 24, 38\.0% now, -2\.0 pts/,
  );
});

test("line history: one line, a later line and no line", () => {
  const one = line([obs("2026-11-24T15:00:00Z", 6000)], "home", NAMES, [], NOW);
  assert.match(one.text, /Cleveland Browns 60\.0%, first recorded Nov 24\./);
  assert.equal(lineHistory([obs("2026-11-30T15:00:00Z", 6000)], "home", NAMES, [], NOW), null);
  assert.equal(lineHistory([], "home", NAMES, [], NOW), null);
  assert.equal(pricedInText(null), null);
});

test("line history: the move since each report, for the injured player's team", () => {
  const rows = [
    obs("2026-11-24T15:00:00Z", 6000),
    obs("2026-11-26T15:00:00Z", 6100),
    obs("2026-11-28T15:00:00Z", 6400),
  ];
  const h = line(
    rows,
    "home",
    NAMES,
    [
      {
        team: "Las Vegas Raiders",
        home: false,
        injuries: [
          {
            player: "Brock Bowers",
            position: "TE",
            status: "out",
            reportedAt: "2026-11-27T12:00:00Z",
          },
          {
            player: "Old Absence",
            position: "DT",
            status: "ir",
            reportedAt: "2026-10-01T12:00:00Z",
          },
        ],
      },
      {
        team: "Cleveland Browns",
        home: true,
        injuries: [
          {
            player: "Late Scratch",
            position: "CB",
            status: "out",
            reportedAt: "2026-11-28T18:00:00Z",
          },
        ],
      },
    ],
    NOW,
  );
  assert.equal(h.reportedBeforeFirst, 1);
  assert.deepEqual(h.sinceReports, [
    "Brock Bowers (TE, Raiders) was listed out on Nov 27: the line has moved -3.0 pts for the Raiders since (toward the Browns).",
  ]);
  const text = pricedInText(h);
  assert.match(text ?? "", /1 listed injury was reported before the line was first recorded/);
  assert.match(text ?? "", /A move after a report is not proof the report caused it\.$/);
});

test("line history: quarterbacks come first and the list is capped", () => {
  const rows = [obs("2026-11-20T15:00:00Z", 5000), obs("2026-11-29T15:00:00Z", 5000)];
  const injuries = [
    ...[21, 22, 23, 24, 25].map((d) => ({
      player: `Player ${String(d)}`,
      position: "LB",
      status: "out",
      reportedAt: `2026-11-${String(d)}T12:00:00Z`,
    })),
    {
      player: "The Passer",
      position: "QB",
      status: "doubtful",
      reportedAt: "2026-11-21T10:00:00Z",
    },
  ];
  const h = line(rows, "home", NAMES, [{ team: "Cleveland Browns", home: true, injuries }], NOW);
  assert.equal(h.sinceReports.length, 4);
  assert.match(
    h.sinceReports[0] ?? "",
    /^The Passer \(QB, Browns\) was listed doubtful on Nov 21: the line has not moved since\./,
  );
  assert.match(h.sinceReports[1] ?? "", /^Player 25/);
});

test("depth chart: the quarterbacks in order, and only a team code makes a URL", () => {
  const payload = {
    depthchart: [
      { name: "Base 3-4 D", positions: { nt: { athletes: [{ displayName: "A Tackle" }] } } },
      {
        name: "3WR 1TE",
        positions: {
          qb: {
            athletes: [{ displayName: "Baker Mayfield" }, { displayName: " Jalon Daniels " }, {}],
          },
        },
      },
    ],
  };
  assert.deepEqual(parseDepthQuarterbacks(payload), ["Baker Mayfield", "Jalon Daniels"]);
  assert.deepEqual(parseDepthQuarterbacks({}), []);
  assert.deepEqual(parseDepthQuarterbacks(null), []);
  assert.equal(
    depthChartUrl("JAC"),
    "https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/jax/depthcharts",
  );
  assert.match(depthChartUrl("LA") ?? "", /teams\/lar\/depthcharts$/);
  assert.match(depthChartUrl("TB") ?? "", /teams\/tb\/depthcharts$/);
  assert.equal(depthChartUrl("../x"), null);
});
