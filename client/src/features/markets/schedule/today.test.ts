import assert from "node:assert/strict";
import { test } from "node:test";

import {
  gamesLine,
  leaguesLine,
  sportOfLeague,
  statusLine,
  todayRows,
  type Catalog,
  type TodayLeague,
} from "./today.ts";

const Icon = () => null;
const sport = (id: Catalog["sports"][number]["id"], coverage: "launch" | "soon" = "soon") => ({
  id,
  label: id.toUpperCase(),
  blurb: "",
  icon: Icon,
  coverage,
});
const CATALOG: Catalog = {
  sports: [sport("nfl", "launch"), sport("nba"), sport("nhl"), sport("soccer"), sport("ncaab")],
  soccer: [
    { id: "epl", label: "Premier League" },
    { id: "laliga", label: "La Liga" },
    { id: "ucl", label: "Champions League" },
    { id: "mls", label: "MLS" },
  ],
};

const league = (leagueId: string, over: Partial<TodayLeague> = {}): TodayLeague => ({
  leagueId,
  displayName: leagueId,
  games: 2,
  live: 0,
  finals: 0,
  firstStartsAt: "2026-12-13T20:00:00.000Z",
  nextStartsAt: "2026-12-14T00:00:00.000Z",
  ...over,
});

void test("each league maps to its navigation entry, the NFL included", () => {
  assert.equal(sportOfLeague("nba", CATALOG), "nba");
  assert.equal(sportOfLeague("ncaam", CATALOG), "ncaab");
  assert.equal(sportOfLeague("ncaaw", CATALOG), "ncaab");
  assert.equal(sportOfLeague("epl", CATALOG), "soccer");
  assert.equal(sportOfLeague("ucl", CATALOG), "soccer");
  assert.equal(sportOfLeague("nfl", CATALOG), "nfl");
  assert.equal(sportOfLeague("xfl", CATALOG), null);
});

void test("rows follow the navigation's order and group college basketball and soccer", () => {
  const rows = todayRows(
    [
      league("epl", { games: 5, finals: 5, nextStartsAt: null }),
      league("ncaaw", { games: 82, live: 2 }),
      league("laliga", { games: 4, nextStartsAt: "2026-12-13T21:00:00.000Z" }),
      league("nba", { games: 6, live: 1 }),
      league("ncaam", { games: 36, live: 3 }),
      league("nfl", { games: 13 }),
      league("mls", { games: 0 }),
    ],
    CATALOG,
  );
  assert.deepEqual(
    rows.map((r) => [r.sport.id, r.games]),
    [
      ["nfl", 13],
      ["nba", 6],
      ["soccer", 9],
      ["ncaab", 118],
    ],
  );
  const [, nba, soccer, college] = rows;
  assert.deepEqual(nba.leagues, []);
  assert.deepEqual(soccer.leagues, ["Premier League", "La Liga"]);
  assert.equal(soccer.nextStartsAt, Date.parse("2026-12-13T21:00:00.000Z"));
  assert.deepEqual(college.leagues, ["Women", "Men"]);
  assert.equal(college.live, 5);
});

void test("the status line says live, then the next start, then all finished", () => {
  const [row] = todayRows([league("nba", { games: 3, live: 1 })], CATALOG);
  assert.ok(row);
  assert.equal(statusLine({ ...row, nextStartsAt: null }), "1 live now");
  // Games on and more to come: both.
  assert.match(
    statusLine({ ...row, nextStartsAt: Date.parse("2026-12-14T00:00:00Z") }, "en-US"),
    /^1 live now, next at \d{1,2}:00\s?(AM|PM)$/,
  );
  assert.match(statusLine({ ...row, live: 0 }, "en-US"), /^Next at \d{1,2}:00\s?(AM|PM)$/);
  assert.equal(statusLine({ ...row, live: 0, nextStartsAt: null, finals: 3 }), "All finished");
  // Something left that is neither live nor ahead (a late start): say nothing.
  assert.equal(statusLine({ ...row, live: 0, nextStartsAt: null, finals: 2 }), "");
});

void test("counts and league lists read plainly", () => {
  assert.equal(gamesLine(1), "1 game");
  assert.equal(gamesLine(12), "12 games");
  assert.equal(leaguesLine(["Men", "Women"]), "Men, Women");
  assert.equal(leaguesLine(["A", "B", "C", "D", "E"]), "A, B and 3 more");
});
