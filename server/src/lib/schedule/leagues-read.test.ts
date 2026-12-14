import assert from "node:assert/strict";
import { test } from "node:test";

import type { LeagueSeasonRow } from "../../db/schema/league-seasons.ts";
import { publicLeague, publicLeagues } from "./leagues-read.ts";
import { OFFICIAL_OPENINGS, officialOpening, type OfficialOpening } from "./official-dates.ts";
import { registryLeague } from "./registry.ts";
import { LEAGUE_REGISTRY, SCHEDULE_LEAGUES } from "./registry.ts";

const NOW = Date.parse("2026-12-14T02:00:00Z");

function row(over: Partial<LeagueSeasonRow>): LeagueSeasonRow {
  return {
    leagueSlug: "mlb",
    season: "2026",
    seasonYear: 2026,
    seasonStartsAt: new Date("2026-02-19T08:00Z"),
    seasonEndsAt: new Date("2026-11-12T07:59Z"),
    phase: "regular",
    phaseName: "Regular Season",
    calendar: { kind: "days", days: [Date.parse("2026-11-01T07:00Z")] },
    factsFetchedAt: new Date(NOW - 3_600_000),
    gamesSyncedAt: new Date(NOW - 3_600_000),
    nextSeasonLabel: "2027",
    nextSeasonStartsAt: new Date("2027-03-25T00:10Z"),
    nextDateConfirmed: false,
    nextDateSource: "espn",
    updatedAt: new Date(NOW),
    ...over,
  };
}

void test("every registry league is listed, with or without a stored season", () => {
  const leagues = publicLeagues(new Map(), new Map(), NOW);
  assert.equal(leagues.length, LEAGUE_REGISTRY.length);
  assert.ok(leagues.every((l) => l.seasonStatus === "DATA_UNAVAILABLE"));
  assert.ok(leagues.every((l) => !("calendar" in l)));
});

void test("only the NFL has markets; the rest are schedule only", () => {
  const leagues = publicLeagues(new Map(), new Map(), NOW);
  assert.deepEqual(
    leagues.filter((l) => l.marketsEnabled).map((l) => l.leagueId),
    ["nfl"],
  );
  assert.ok(SCHEDULE_LEAGUES.every((l) => !l.marketsEnabled && l.leagueId !== "nfl"));
});

void test("an offseason league carries its opener, unconfirmed until checked", () => {
  const [mlb] = publicLeagues(new Map([["mlb", row({})]]), new Map(), NOW, "mlb");
  assert.ok(mlb);
  assert.equal(mlb.seasonStatus, "OFFSEASON");
  assert.equal(mlb.nextSeason, "2027");
  assert.equal(mlb.nextSeasonStartDate, "2027-03-25T00:10:00.000Z");
  assert.equal(mlb.dateConfirmed, false);
  assert.equal(mlb.dateSource, "espn");
  assert.equal(mlb.calendar?.kind, "days");
});

void test("an opener in the past is not reported", () => {
  const stale = row({ nextSeasonStartsAt: new Date(NOW - 1000), nextDateConfirmed: true });
  const [mlb] = publicLeagues(new Map([["mlb", stale]]), new Map(), NOW, "mlb");
  assert.equal(mlb.nextSeasonStartDate, null);
  assert.equal(mlb.dateConfirmed, false);
});

void test("an active league with no market is active, and says markets are off", () => {
  const nba = row({
    leagueSlug: "nba",
    seasonEndsAt: new Date("2027-06-26T06:59Z"),
    calendar: {
      kind: "days",
      days: [Date.parse("2026-10-20T07:00Z"), Date.parse("2026-12-14T08:00Z")],
    },
    nextSeasonLabel: null,
    nextSeasonStartsAt: null,
    nextDateSource: null,
  });
  const windows = new Map([["nba", { nextGameAt: NOW + 3_600_000, liveNow: true }]]);
  const [l] = publicLeagues(new Map([["nba", nba]]), windows, NOW, "nba");
  assert.equal(l.seasonStatus, "ACTIVE");
  assert.equal(l.marketsEnabled, false);
  assert.equal(l.nextGameAt, new Date(NOW + 3_600_000).toISOString());
});

void test("a single league read carries the dates its stored games cover", () => {
  const from = Date.parse("2026-12-01T00:00:00Z");
  const to = Date.parse("2027-01-31T03:00:00Z");
  const [nba] = publicLeagues(new Map(), new Map(), NOW, "nba", { from, to });
  assert.equal(nba.gamesFrom, "2026-12-01T00:00:00.000Z");
  assert.equal(nba.gamesTo, "2027-01-31T03:00:00.000Z");
  const [none] = publicLeagues(new Map(), new Map(), NOW, "nba", null);
  assert.equal("gamesFrom" in none, false);
  assert.equal("gamesFrom" in publicLeagues(new Map(), new Map(), NOW)[1], false);
});

const MLB_OFFICIAL: OfficialOpening = {
  leagueId: "mlb",
  season: "2027",
  startsAt: "2027-03-24T23:05:00.000Z",
  source: "https://example.test/mlb-2027",
  checkedOn: "2026-12-14",
};

function mlb(over: Partial<LeagueSeasonRow>, officials: OfficialOpening[]) {
  const league = registryLeague("mlb");
  assert.ok(league);
  return publicLeague(league, row(over), undefined, NOW, false, officials);
}

void test("a date from the feed alone is never confirmed", () => {
  const l = mlb({}, []);
  assert.equal(l.dateConfirmed, false);
  assert.equal(l.dateSource, "espn");
  assert.equal(l.nextSeasonStartDate, "2027-03-25T00:10:00.000Z");
});

void test("an announced date that matches the feed confirms it and keeps the feed's time", () => {
  const l = mlb({}, [MLB_OFFICIAL]);
  assert.equal(l.dateConfirmed, true);
  assert.equal(l.dateSource, MLB_OFFICIAL.source);
  assert.equal(l.nextSeasonStartDate, "2027-03-25T00:10:00.000Z");
  assert.equal(l.nextSeason, "2027");
});

void test("an announced date is shown when the feed has none or a different one", () => {
  const none = mlb({ nextSeasonStartsAt: null, nextSeasonLabel: null, nextDateSource: null }, [
    MLB_OFFICIAL,
  ]);
  assert.equal(none.dateConfirmed, true);
  assert.equal(none.nextSeasonStartDate, MLB_OFFICIAL.startsAt);
  assert.equal(none.nextSeason, "2027");
  const moved = mlb({ nextSeasonStartsAt: new Date("2027-04-01T00:10Z") }, [MLB_OFFICIAL]);
  assert.equal(moved.dateConfirmed, true);
  assert.equal(moved.nextSeasonStartDate, MLB_OFFICIAL.startsAt);
});

void test("an announced date stops applying once it has passed", () => {
  assert.equal(officialOpening("mlb", Date.parse("2027-03-25T12:00Z"), [MLB_OFFICIAL]), null);
  assert.equal(officialOpening("nba", NOW, [MLB_OFFICIAL]), null);
  assert.equal(officialOpening("mlb", NOW, [MLB_OFFICIAL]), MLB_OFFICIAL);
});

void test("every listed opening names a known league, a real time and the league's own page", () => {
  for (const o of OFFICIAL_OPENINGS) {
    assert.ok(registryLeague(o.leagueId), o.leagueId);
    assert.ok(Number.isFinite(Date.parse(o.startsAt)), o.startsAt);
    assert.match(o.source, /^https:\/\//);
    assert.match(o.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Date.parse(o.startsAt) > Date.parse(o.checkedOn));
  }
  // The two confirmed on 2026-12-14.
  assert.equal(officialOpening("mls", NOW)?.startsAt, "2027-02-20T01:00:00.000Z");
  assert.equal(officialOpening("ligamx", NOW)?.season, "Clausura 2027");
  assert.equal(officialOpening("mlb", NOW), null);
  assert.equal(officialOpening("wnba", NOW), null);
});

void test("last season's days stop at the gap before the season before it", async () => {
  const { lastSeasonDays } = await import("./store.ts");
  const day = (iso: string) => Date.parse(iso);
  const days = [
    day("2025-10-30T07:00Z"), // the tail of the season before
    day("2025-11-01T07:00Z"),
    day("2026-03-26T07:00Z"),
    day("2026-03-27T07:00Z"),
    day("2026-05-10T07:00Z"),
    day("2026-06-20T07:00Z"),
    day("2026-07-12T07:00Z"),
    day("2026-07-16T07:00Z"), // a mid-season break is not a new season
    day("2026-08-30T07:00Z"),
    day("2026-10-28T07:00Z"),
  ];
  assert.deepEqual(lastSeasonDays(days), days.slice(2));
  assert.deepEqual(lastSeasonDays([]), []);
  assert.deepEqual(lastSeasonDays([days[0] ?? 0]), [days[0]]);
});
