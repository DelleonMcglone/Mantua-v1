import assert from "node:assert/strict";
import { test } from "node:test";

import { SCHEDULE_LEAGUES } from "../../schedule/registry.ts";
import {
  BASE_RATING,
  type EloFinal,
  LEAGUE_ELO_PARAMS,
  type LeagueEloParams,
  OFFSEASON_GAP_DAYS,
  forecastGame,
  rateLeague,
  scheduleEloVersion,
} from "./model.ts";

const DAY = 86_400;
const T0 = Date.parse("2026-10-01T00:00:00Z") / 1000;
const P: LeagueEloParams = { k: 20, home: 100, carry: 0.75, minGames: 2 };

const fin = (home: string, away: string, hs: number, as: number, day: number): EloFinal => ({
  home,
  away,
  homeScore: hs,
  awayScore: as,
  startsAt: T0 + day * DAY,
  neutral: false,
});

void test("every schedule league has settings, and the NFL has none", () => {
  for (const l of SCHEDULE_LEAGUES) {
    if (l.leagueId === "nfl") continue;
    assert.ok(l.leagueId in LEAGUE_ELO_PARAMS, l.leagueId);
  }
  assert.equal("nfl" in LEAGUE_ELO_PARAMS, false);
});

void test("only soccer forecasts a draw", () => {
  for (const l of SCHEDULE_LEAGUES) {
    if (l.leagueId === "nfl") continue;
    const p = LEAGUE_ELO_PARAMS[l.leagueId];
    assert.equal(p.drawRate !== undefined, l.sportId === "soccer", l.leagueId);
  }
});

void test("the version names the league and every setting", () => {
  assert.equal(
    scheduleEloVersion("nba", LEAGUE_ELO_PARAMS.nba),
    "elo-league-v1-nba-k20-h100-c0.75-m10",
  );
  assert.equal(
    scheduleEloVersion("epl", LEAGUE_ELO_PARAMS.epl),
    "elo-league-v1-epl-k20-h65-c0.8-m8-d0.26",
  );
  for (const id of Object.keys(LEAGUE_ELO_PARAMS) as (keyof typeof LEAGUE_ELO_PARAMS)[]) {
    assert.ok(scheduleEloVersion(id, LEAGUE_ELO_PARAMS[id]).length <= 64, id);
  }
});

void test("a winner gains what the loser gives up, and ratings use the order of play", () => {
  const r = rateLeague([fin("A", "B", 110, 100, 2), fin("B", "A", 90, 100, 1)], P);
  const a = r.teams.get("A");
  const b = r.teams.get("B");
  assert.ok(a && b);
  assert.ok(Math.abs(a.rating + b.rating - 2 * BASE_RATING) < 1e-9);
  assert.ok(a.rating > BASE_RATING);
  assert.equal(a.games, 2);
  assert.equal(r.finals, 2);
  assert.equal(r.latestAt, T0 + 2 * DAY);
});

void test("a side with too few finals gets no forecast", () => {
  const r = rateLeague([fin("A", "B", 1, 0, 1), fin("A", "C", 1, 0, 2)], P);
  assert.ok(forecastGame(r, "A", "B", false, T0 + 3 * DAY, P) === null);
  assert.ok(forecastGame(r, "A", "Z", false, T0 + 3 * DAY, P) === null);
});

void test("two-way forecasts add up, and home advantage counts only off a neutral site", () => {
  const r = rateLeague([fin("A", "B", 100, 100, 1), fin("B", "A", 100, 100, 2)], {
    ...P,
    home: 0,
  });
  const home = forecastGame(r, "A", "B", false, T0 + 3 * DAY, P);
  const neutral = forecastGame(r, "A", "B", true, T0 + 3 * DAY, P);
  assert.ok(home && neutral);
  assert.equal(home.homeBps + home.awayBps, 10_000);
  assert.equal(home.drawBps, undefined);
  assert.equal(neutral.homeBps, 5_000);
  assert.ok(home.homeBps > 6_000);
});

void test("soccer splits out a draw, largest between equal sides", () => {
  const S: LeagueEloParams = { k: 20, home: 0, carry: 0.8, minGames: 1, drawRate: 0.26 };
  const even = rateLeague([fin("A", "B", 1, 1, 1)], S);
  const f = forecastGame(even, "A", "B", false, T0 + 2 * DAY, S);
  assert.ok(f?.drawBps !== undefined);
  assert.equal(f.drawBps, 2_600);
  assert.equal(f.homeBps + f.awayBps + f.drawBps, 10_000);
  const lopsided = rateLeague(
    Array.from({ length: 10 }, (_, i) => fin("A", "B", 4, 0, i + 1)),
    S,
  );
  const g = forecastGame(lopsided, "A", "B", false, T0 + 12 * DAY, S);
  assert.ok(g?.drawBps !== undefined);
  assert.ok(g.drawBps < 2_600);
  assert.ok(g.homeBps > g.awayBps);
  assert.equal(g.homeBps + g.awayBps + g.drawBps, 10_000);
});

void test("a long gap pulls a rating toward the mean", () => {
  const games = Array.from({ length: 6 }, (_, i) => fin("A", "B", 120, 90, i + 1));
  const r = rateLeague(games, P);
  const a = r.teams.get("A");
  assert.ok(a);
  const soon = forecastGame(r, "A", "B", true, T0 + 10 * DAY, P);
  const later = forecastGame(r, "A", "B", true, T0 + (OFFSEASON_GAP_DAYS + 30) * DAY, P);
  assert.ok(soon && later);
  assert.equal(soon.homeRating, a.rating);
  assert.ok(Math.abs(later.homeRating - (BASE_RATING + (a.rating - BASE_RATING) * P.carry)) < 1e-9);
  assert.ok(later.homeBps < soon.homeBps);
});
