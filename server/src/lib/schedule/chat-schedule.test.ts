import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CHAT_SCHEDULE_LEAGUES,
  CHAT_SCHEDULE_MAX_DAYS,
  CHAT_SCHEDULE_MAX_GAMES,
  CHAT_SCHEDULE_NOTE,
  chatGames,
  chatTeamMatches,
  CHAT_STANDINGS_MAX_ROWS,
  chatWindow,
  readLeagueScheduleForChat,
  conferenceNames,
  conferenceTeams,
  readLeagueStandingsForChat,
  tableMatches,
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
  const db = {} as unknown as Parameters<typeof readLeagueScheduleForChat>[0];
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
  assert.match(CHAT_SCHEDULE_NOTE, /no forecast model on show/);
  assert.match(CHAT_SCHEDULE_NOTE, /never as Mantua's view/);
});

void test("a game still to be played carries the book's line; a played one does not", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const line = { lineHomeBps: 6_240, lineBook: "DraftKings", lineAt: NOW };
  const [ahead] = chatGames([row(line)], window, "", "").games;
  assert.deepEqual(ahead.bookLine, { home: 62, away: 38, book: "DraftKings" });
  const soccer = chatGames(
    [row({ ...line, lineHomeBps: 4_500, lineDrawBps: 2_700 })],
    window,
    "",
    "",
  ).games[0];
  assert.deepEqual(soccer.bookLine, { home: 45, away: 28, draw: 27, book: "DraftKings" });
  for (const status of ["in_progress", "final"]) {
    assert.equal(
      chatGames([row({ ...line, status })], window, "", "").games[0].bookLine,
      undefined,
    );
  }
});

const standingsRow = (rank: number, team: string, abbreviation: string) => ({
  rank,
  team,
  abbreviation,
  record: "1-0",
  played: 1,
  wins: 1,
  losses: 0,
  ties: null,
  otLosses: null,
  points: null,
  pct: "1.000",
  gamesBehind: "-",
  diff: "+1",
  streak: "W1",
});
const stored = (groups: number, rowsEach: number) => () =>
  Promise.resolve({
    leagueId: "x",
    season: "2026-27",
    fetchedAt: Date.parse("2026-12-13T10:15:00Z"),
    groups: Array.from({ length: groups }, (_, g) => ({
      name: g === 0 ? "Big Ten Conference" : `Conference ${String(g)}`,
      rows: Array.from({ length: rowsEach }, (_, r) =>
        standingsRow(
          r + 1,
          g === 0 && r === 0 ? "Purdue Boilermakers" : `Team ${String(g)}-${String(r)}`,
          `T${String(g)}${String(r)}`,
        ),
      ),
    })),
  });
const noDb = {} as unknown as Parameters<typeof readLeagueStandingsForChat>[0];

void test("standings: a league with a few tables returns them all, with the season and the facts-only note", async () => {
  const out = await readLeagueStandingsForChat(noDb, { league: "nba" }, stored(2, 15));
  assert.ok(!("error" in out));
  assert.equal(out.season, "2026-27");
  assert.equal(out.updatedEastern, "Sun 2026-12-13 05:15 EST");
  assert.equal(out.groups.length, 2);
  assert.equal(out.truncated, false);
  assert.equal(out.note, CHAT_SCHEDULE_NOTE);
});

void test("standings: a league with many tables gives the names until a group or a team narrows it", async () => {
  const all = await readLeagueStandingsForChat(noDb, { league: "ncaam" }, stored(32, 11));
  assert.ok(!("error" in all));
  assert.equal(all.groups.length, 0);
  assert.equal(all.groupNames.length, 32);
  const byGroup = await readLeagueStandingsForChat(
    noDb,
    { league: "ncaam", group: "big ten" },
    stored(32, 11),
  );
  assert.ok(!("error" in byGroup));
  assert.deepEqual(
    byGroup.groups.map((g) => g.name),
    ["Big Ten Conference"],
  );
  const byTeam = await readLeagueStandingsForChat(
    noDb,
    { league: "ncaam", team: "Purdue" },
    stored(32, 11),
  );
  assert.ok(!("error" in byTeam));
  assert.deepEqual(
    byTeam.groups.map((g) => g.name),
    ["Big Ten Conference"],
  );
  assert.equal(byTeam.groups[0]?.rows.length, 11);
});

void test("standings: a long answer is cut at the cap and says so; the NFL and an empty store are turned back", async () => {
  const long = await readLeagueStandingsForChat(noDb, { league: "ucl" }, stored(1, 36));
  assert.ok(!("error" in long));
  assert.equal(long.groups[0]?.rows.length, 36);
  const cut = await readLeagueStandingsForChat(noDb, { league: "nba" }, stored(3, 20));
  assert.ok(!("error" in cut));
  assert.equal(
    cut.groups.reduce((n, g) => n + g.rows.length, 0),
    CHAT_STANDINGS_MAX_ROWS,
  );
  assert.equal(cut.truncated, true);
  const nfl = await readLeagueStandingsForChat(noDb, { league: "nfl" }, stored(1, 1));
  assert.ok("error" in nfl);
  assert.match(nfl.error, /get_standings/);
  const none = await readLeagueStandingsForChat(noDb, { league: "nba" }, () =>
    Promise.resolve(null),
  );
  assert.ok("error" in none);
  assert.match(none.error, /No standings are stored for NBA yet/);
});

void test("a game with no time announced gives the chat its day and no clock time", () => {
  const tbd = row({ startsAt: new Date("2026-12-20T05:00:00Z"), timeTbd: true });
  const set = row({ providerEventId: "2", startsAt: new Date("2026-12-20T18:05:00Z") });
  const { games } = chatGames([tbd, set], { from: "2026-12-14", to: "2026-12-31" }, "", "");
  assert.equal(games[0]?.startEastern, "Sun 2026-12-20, time not announced");
  assert.equal(games[1]?.startEastern, "Sun 2026-12-20 13:05 EST");
});

void test("a college game carries each ranked side's ranking, and ranked narrows to those games", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const duke = row({
    providerEventId: "d",
    homeTeam: "Duke Blue Devils",
    awayTeam: "Campbell Fighting Camels",
    homeRank: 6,
    awayRank: null,
  });
  const plain = row({ providerEventId: "p", homeRank: null, awayRank: 99 });
  const all = chatGames([duke, plain], window, "", "").games;
  assert.equal(all.length, 2);
  assert.equal(all[0]?.homeRank, 6);
  assert.equal("awayRank" in (all[0] ?? {}), false);
  assert.equal("homeRank" in (all[1] ?? {}), false);
  assert.equal("awayRank" in (all[1] ?? {}), false);
  const ranked = chatGames([duke, plain], window, "", "", true).games;
  assert.deepEqual(
    ranked.map((g) => g.home),
    ["Duke Blue Devils"],
  );
  // Still nothing that reads as a chance.
  assert.equal(/robab|odds|percent/i.test(JSON.stringify(all)), false);
});

void test("standings: a college league gives its national poll first, and a team its own line in it with its whole conference", async () => {
  const withPoll = async () => {
    const base = await stored(32, 18)();
    return {
      ...base,
      groups: [
        {
          name: "AP Top 25 (Week 6)",
          kind: "ranking" as const,
          rows: Array.from({ length: 25 }, (_, r) => ({
            ...standingsRow(
              r + 1,
              r === 1 ? "Purdue Boilermakers" : `Ranked ${String(r)}`,
              `R${String(r)}`,
            ),
            previousRank: r === 1 ? 4 : null,
          })),
        },
        ...base.groups,
      ],
    };
  };
  // Nothing to narrow by: the poll, and every table's name.
  const all = await readLeagueStandingsForChat(noDb, { league: "ncaam" }, withPoll);
  assert.ok(!("error" in all));
  assert.deepEqual(
    all.groups.map((g) => [g.name, g.kind, g.rows.length]),
    [["AP Top 25 (Week 6)", "ranking", 25]],
  );
  assert.equal(all.groupNames.length, 33);
  assert.equal(all.truncated, false);
  // A team: one line from the poll, and all 18 of its conference.
  const purdue = await readLeagueStandingsForChat(
    noDb,
    { league: "ncaam", team: "purdue" },
    withPoll,
  );
  assert.ok(!("error" in purdue));
  assert.deepEqual(
    purdue.groups.map((g) => [g.name, g.rows.length]),
    [
      ["AP Top 25 (Week 6)", 1],
      ["Big Ten Conference", 18],
    ],
  );
  assert.equal(purdue.groups[0]?.rows[0]?.previousRank, 4);
  assert.equal(purdue.truncated, false);
  assert.equal("kind" in (purdue.groups[1] ?? {}), false);
  // A conference by name is still only that conference.
  const bigTen = await readLeagueStandingsForChat(
    noDb,
    { league: "ncaam", group: "big ten" },
    withPoll,
  );
  assert.ok(!("error" in bigTen));
  assert.deepEqual(
    bigTen.groups.map((g) => g.name),
    ["Big Ten Conference"],
  );
});

void test("a game that belongs to an event carries its name, and an ordinary game carries none", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const bowl = row({ providerEventId: "b", eventNote: "  Rose Bowl Game" });
  const [named, plain, empty] = chatGames(
    [bowl, row({ providerEventId: "p" }), row({ providerEventId: "e", eventNote: null })],
    window,
    "",
    "",
  ).games;
  assert.equal(named.event, "Rose Bowl Game");
  assert.equal("event" in plain, false);
  assert.equal("event" in empty, false);
});

void test("a conference cuts the games to those with a side in its table; the poll and a small league have none", async () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const college = await stored(6, 3)();
  const poll = {
    name: "AP Top 25 (Week 6)",
    kind: "ranking" as const,
    rows: [standingsRow(1, "Big Ten Polled", "BTP")],
  };
  const standings = { ...college, groups: [poll, ...college.groups] };
  const bigTen = conferenceTeams(standings, "big ten");
  assert.ok(bigTen);
  assert.deepEqual(bigTen.conferences, ["Big Ten Conference"]);
  assert.equal(bigTen.teams.size, 3);
  const home = row({
    providerEventId: "h",
    homeTeam: "Purdue Boilermakers",
    awayTeam: "Elsewhere U",
  });
  const away = row({
    providerEventId: "a",
    homeTeam: "Elsewhere U",
    awayTeam: "Purdue Boilermakers",
  });
  const other = row({ providerEventId: "o", homeTeam: "Team 2-0", awayTeam: "Team 3-0" });
  const cut = chatGames([home, away, other], window, "", "", false, bigTen.teams).games;
  assert.equal(cut.length, 2);
  assert.equal(chatGames([home, away, other], window, "", "").games.length, 3);
  // A poll's name is never a conference, and no match is no answer.
  assert.equal(conferenceTeams(standings, "AP Top"), null);
  assert.equal(conferenceTeams(standings, "Ivy"), null);
  assert.equal(conferenceTeams(standings, "  "), null);
  assert.equal(conferenceTeams(null, "big ten"), null);
  // Two or three tables are not conferences in this sense.
  assert.equal(conferenceTeams(await stored(2, 3)(), "big ten"), null);
  assert.deepEqual(conferenceNames(await stored(2, 3)()), []);
  assert.equal(conferenceNames(standings).length, 6);
  // Initials and the one common short name find their table.
  const named = {
    ...college,
    groups: college.groups.map((g, i) => ({
      ...g,
      name:
        ["Atlantic Coast Conference", "Southeastern Conference", "Mid-American Conference"][i] ??
        g.name,
    })),
  };
  assert.deepEqual(conferenceTeams(named, "ACC")?.conferences, ["Atlantic Coast Conference"]);
  assert.deepEqual(conferenceTeams(named, "SEC")?.conferences, ["Southeastern Conference"]);
  assert.deepEqual(conferenceTeams(named, "mac")?.conferences, ["Mid-American Conference"]);
});

void test("a standings table is found by its initials or a known short name, as well as by its name", async () => {
  assert.equal(tableMatches("Atlantic Coast Conference", "ACC"), true);
  assert.equal(tableMatches("Mid-American Conference", "mac"), true);
  assert.equal(tableMatches("Southeastern Conference", "SEC"), true);
  assert.equal(tableMatches("Big Ten Conference", "big ten"), true);
  assert.equal(tableMatches("Eastern Conference", "east"), true);
  assert.equal(tableMatches("Big Ten Conference", "ACC"), false);
  assert.equal(tableMatches("Big Ten Conference", ""), false);
  const named = async () => {
    const base = await stored(32, 3)();
    return {
      ...base,
      groups: base.groups.map((g, i) =>
        i === 1
          ? { ...g, name: "Atlantic Coast Conference" }
          : i === 2
            ? { ...g, name: "Southeastern Conference" }
            : g,
      ),
    };
  };
  for (const [group, name] of [
    ["ACC", "Atlantic Coast Conference"],
    ["SEC", "Southeastern Conference"],
  ] as const) {
    const out = await readLeagueStandingsForChat(noDb, { league: "ncaam", group }, named);
    assert.ok(!("error" in out));
    assert.deepEqual(
      out.groups.map((g) => g.name),
      [name],
    );
  }
});

void test("a game that is not over says where it is shown; a final and an unlisted game do not", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const listed = row({ providerEventId: "l", broadcast: "  ESPN, ABC" });
  const over = row({ providerEventId: "f", status: "final", broadcast: "TNT" });
  const games = chatGames(
    [listed, over, row({ providerEventId: "n" }), row({ providerEventId: "e", broadcast: null })],
    window,
    "",
    "",
  ).games;
  assert.equal(games[0]?.shownOn, "ESPN, ABC");
  for (const g of games.slice(1)) assert.equal("shownOn" in g, false);
});

void test("a game at a neutral site says so, and one at a side's own ground does not", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const games = chatGames(
    [
      row({ providerEventId: "n", neutralSite: true }),
      row({ providerEventId: "f", neutralSite: true, status: "final" }),
      row({ providerEventId: "h", neutralSite: false }),
      row({ providerEventId: "u" }),
    ],
    window,
    "",
    "",
  ).games;
  assert.equal(games[0]?.neutralSite, true);
  assert.equal(games[1]?.neutralSite, true);
  for (const g of games.slice(2)) assert.equal("neutralSite" in g, false);
});

void test("a neutral-site game names where it is played, and no other game does", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const games = chatGames(
    [
      row({ providerEventId: "n", neutralSite: true, venueName: "PSD Bank Dome" }),
      row({ providerEventId: "x", neutralSite: true, venueName: null }),
      row({ providerEventId: "h", neutralSite: false, venueName: "TD Garden" }),
    ],
    window,
    "",
    "",
  ).games;
  assert.equal(games[0]?.venue, "PSD Bank Dome");
  for (const g of games.slice(1)) assert.equal("venue" in g, false);
});

void test("a game whose start moved says what it was, and one back on says so", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const change = (providerEventId: string, kind: string, old: string) => ({
    providerEventId,
    kind,
    oldStartsAt: new Date(old),
    newStartsAt: new Date("2026-12-15T00:30:00Z"),
    detectedAt: new Date("2026-12-10T12:00:00Z"),
  });
  const games = chatGames(
    [
      row({ providerEventId: "moved" }),
      row({ providerEventId: "back" }),
      row({ providerEventId: "played", status: "final" }),
      row({ providerEventId: "same" }),
    ],
    window,
    "",
    "",
    false,
    undefined,
    [
      change("moved", "rescheduled", "2026-12-13T00:30:00Z"),
      change("back", "resumed", "2026-12-15T00:30:00Z"),
      change("played", "rescheduled", "2026-12-13T00:30:00Z"),
    ],
  ).games;
  assert.equal(games[0]?.previousStartEastern, "Sat 2026-12-12 19:30 EST");
  assert.equal("backOn" in (games[0] ?? {}), false);
  assert.equal(games[1]?.backOn, true);
  assert.equal("previousStartEastern" in (games[1] ?? {}), false);
  for (const g of games.slice(2)) {
    assert.equal("previousStartEastern" in g, false);
    assert.equal("backOn" in g, false);
  }
});

void test("a game being played says where it stands in the chat read; no other game does", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const games = chatGames(
    [
      row({ providerEventId: "l", status: "in_progress", liveDetail: "Top 7th" }),
      row({ providerEventId: "f", status: "final", liveDetail: "Final" }),
      row({ providerEventId: "n", status: "in_progress", liveDetail: null }),
    ],
    window,
    "",
    "",
  ).games;
  assert.equal(games[0]?.liveDetail, "Top 7th");
  for (const g of games.slice(1)) assert.equal("liveDetail" in g, false);
});

void test("a finished game past regular time says how it ended in the chat read", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const games = chatGames(
    [
      row({ providerEventId: "o", status: "final", finalDetail: "Final/OT" }),
      row({ providerEventId: "r", status: "final", finalDetail: null }),
      row({ providerEventId: "s", status: "scheduled", finalDetail: "Final/OT" }),
    ],
    window,
    "",
    "",
  ).games;
  assert.equal(games[0]?.finalDetail, "Final/OT");
  for (const g of games.slice(1)) assert.equal("finalDetail" in g, false);
});

void test("a tie settled on penalties carries both shootout scores in the chat read", () => {
  const window = { from: "2026-12-01", to: "2026-12-31" };
  const games = chatGames(
    [
      row({ providerEventId: "p", status: "final", homeShootout: 4, awayShootout: 3 }),
      row({ providerEventId: "h", status: "final", homeShootout: 4, awayShootout: null }),
      row({ providerEventId: "l", status: "in_progress", homeShootout: 4, awayShootout: 3 }),
    ],
    window,
    "",
    "",
  ).games;
  assert.equal(games[0]?.homeShootout, 4);
  assert.equal(games[0]?.awayShootout, 3);
  for (const g of games.slice(1)) assert.equal("homeShootout" in g, false);
});
