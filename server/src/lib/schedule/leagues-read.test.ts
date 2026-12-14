import assert from "node:assert/strict";
import { test } from "node:test";

import type { LeagueSeasonRow } from "../../db/schema/league-seasons.ts";
import { publicLeagues } from "./leagues-read.ts";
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
