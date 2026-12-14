import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CHAT_SCHEDULE_LEAGUES,
  CHAT_SCHEDULE_MAX_DAYS,
  CHAT_SCHEDULE_MAX_GAMES,
  CHAT_SCHEDULE_NOTE,
  chatGames,
  chatTeamMatches,
  chatWindow,
  readLeagueScheduleForChat,
} from "./chat-schedule.ts";
import type { ScheduleSlateRow } from "./store.ts";

const NOW = new Date("2026-12-14T03:00:00Z"); // Sunday evening, Eastern Dec 13

function row(over: Partial<ScheduleSlateRow> = {}): ScheduleSlateRow {
  return {
    providerEventId: "1",
    startsAt: new Date("2026-12-15T00:30:00Z"),
    status: "scheduled",
    homeTeam: "Boston Celtics",
    awayTeam: "New York Knicks",
    homeTeamKey: "nba:BOS",
    awayTeamKey: "nba:NY",
    homeScore: 0,
    awayScore: 0,
    lastPolledAt: NOW,
    homeLogo: null,
    awayLogo: null,
    homeOpeningProbability: null,
    homeAbbreviation: "BOS",
    awayAbbreviation: "NY",
    ...over,
  };
}

void test("the tool covers every schedule league and never the NFL", () => {
  assert.equal(CHAT_SCHEDULE_LEAGUES.includes("nfl"), false);
  for (const id of ["nba", "wnba", "mlb", "nhl", "ncaaf", "ncaam", "ncaaw", "epl", "ucl", "mls"]) {
    assert.equal(CHAT_SCHEDULE_LEAGUES.includes(id), true, id);
  }
});

void test("the NFL and an unknown league are refused before any read", async () => {
  // No database is touched: a read would throw on this stand-in.
  const db = {} as Parameters<typeof readLeagueScheduleForChat>[0];
  const nfl = await readLeagueScheduleForChat(db, { league: "nfl" }, NOW);
  assert.ok("error" in nfl);
  assert.match(nfl.error, /get_nfl_schedule/);
  const unknown = await readLeagueScheduleForChat(db, { league: "xfl" }, NOW);
  assert.ok("error" in unknown);
  assert.deepEqual(unknown.leagues, CHAT_SCHEDULE_LEAGUES);
});

void test("a team is found by city, nickname, abbreviation, or without its accent", () => {
  for (const q of ["celtics", "Boston", "BOS", "bos", "knicks", "new york", ""]) {
    assert.equal(chatTeamMatches(row(), q), true, q);
  }
  for (const q of ["lakers", "LAL"]) assert.equal(chatTeamMatches(row(), q), false, q);
  const club = row({ homeTeam: "Atlético Madrid", homeAbbreviation: "ATM" });
  assert.equal(chatTeamMatches(club, "atletico"), true);
});

void test("with no dates a league gets today and two days; a team gets a month each way", () => {
  assert.deepEqual(chatWindow({}, NOW), { from: "2026-12-13", to: "2026-12-15" });
  assert.deepEqual(chatWindow({ team: "celtics" }, NOW), { from: "2026-11-13", to: "2027-01-12" });
  assert.deepEqual(chatWindow({ from: "2026-12-20" }, NOW), {
    from: "2026-12-20",
    to: "2026-12-22",
  });
  // An end before the start is the start; a year is cut to the cap.
  assert.deepEqual(chatWindow({ from: "2026-12-20", to: "2026-12-01" }, NOW), {
    from: "2026-12-20",
    to: "2026-12-20",
  });
  const wide = chatWindow({ from: "2026-01-01", to: "2026-12-31" }, NOW);
  assert.equal((Date.parse(wide.to) - Date.parse(wide.from)) / 86_400_000, CHAT_SCHEDULE_MAX_DAYS);
  // A date that is not a date is ignored.
  assert.deepEqual(chatWindow({ from: "next week", to: 5 }, NOW), {
    from: "2026-12-13",
    to: "2026-12-15",
  });
});

void test("games are cut to the Eastern days asked for and carry an Eastern start", () => {
  const window = { from: "2026-12-14", to: "2026-12-14" };
  const lateSunday = row({ providerEventId: "0", startsAt: new Date("2026-12-14T03:30:00Z") });
  const monday = row({ providerEventId: "1", startsAt: new Date("2026-12-15T00:30:00Z") });
  const { games, truncated } = chatGames([lateSunday, monday], window, "", "");
  // 03:30 UTC on the 14th is still Sunday the 13th in the East.
  assert.equal(games.length, 1);
  assert.equal(games[0]?.startEastern, "Mon 2026-12-14 19:30 EST");
  assert.equal(truncated, false);
});

void test("a game that has not started carries no score; a finished one carries its own", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const final = row({ status: "final", homeScore: 115, awayScore: 105 });
  const [upcoming, done] = chatGames([row(), final], window, "", "").games;
  assert.equal(upcoming.homeScore, null);
  assert.equal(upcoming.awayScore, null);
  assert.deepEqual([done.homeScore, done.awayScore], [115, 105]);
});

void test("team and opponent narrow together, and a long list says it was cut", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const other = row({ awayTeam: "Miami Heat", awayAbbreviation: "MIA" });
  assert.equal(chatGames([row(), other], window, "celtics", "").games.length, 2);
  assert.equal(chatGames([row(), other], window, "celtics", "heat").games.length, 1);
  const many = Array.from({ length: CHAT_SCHEDULE_MAX_GAMES + 5 }, () => row());
  const cut = chatGames(many, window, "", "");
  assert.equal(cut.games.length, CHAT_SCHEDULE_MAX_GAMES);
  assert.equal(cut.truncated, true);
});

void test("nothing the tool returns is a probability, and the note says why", () => {
  const out = chatGames(
    [row({ homeOpeningProbability: "0.6" })],
    { from: "2026-12-01", to: "2026-12-31" },
    "",
    "",
  );
  assert.equal(/prob|odds|bps|line/i.test(JSON.stringify(out)), false);
  assert.match(CHAT_SCHEDULE_NOTE, /no market and no model/);
});
