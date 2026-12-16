import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MIN_FILLS_FOR_TRADING,
  pickFeatured,
  readerWeekday,
  type FeaturedCandidate,
} from "./featured.ts";
import type { LeagueStandings, StandingsRow } from "./standings.ts";

/** 2026-12-14 at the given Eastern hour (EST is UTC-5). */
const eastern = (hour: number) => new Date(Date.UTC(2026, 11, 14, hour + 5, 0));

const game = (over: Partial<FeaturedCandidate> = {}): FeaturedCandidate => ({
  leagueId: "nba",
  providerEventId: "g",
  startsAt: eastern(15),
  status: "scheduled",
  homeTeam: "Home Team",
  awayTeam: "Away Team",
  homeAbbreviation: "HOM",
  awayAbbreviation: "AWY",
  homeLogo: null,
  awayLogo: null,
  homeRank: null,
  awayRank: null,
  broadcast: null,
  eventNote: null,
  neutralSite: null,
  venueName: null,
  homeScore: null,
  awayScore: null,
  liveDetail: null,
  ...over,
});

/** The pick, which these cases always have. */
function must<T>(v: T | null): T {
  assert.ok(v);
  return v;
}

const none = new Map<string, LeagueStandings>();
const noTrading = new Map();

void test("no game still to come or being played: nothing is featured", () => {
  assert.equal(pickFeatured([], none, noTrading), null);
  assert.equal(pickFeatured([game({ status: "final" })], none, noTrading), null);
});

void test("a nationally televised evening game comes first, whatever its league", () => {
  const picked = must(
    pickFeatured(
      [
        game({ providerEventId: "nfl-afternoon", leagueId: "nfl", broadcast: "CBS" }),
        game({ providerEventId: "bowl-noon", leagueId: "ncaaf", eventNote: "Rose Bowl" }),
        game({
          providerEventId: "nba-night",
          leagueId: "nba",
          broadcast: "ESPN",
          startsAt: eastern(20),
        }),
      ],
      none,
      noTrading,
    ),
  );
  assert.equal(picked.providerEventId, "nba-night");
  assert.deepEqual(picked.reasons, ["primetime"]);
  assert.equal(picked.marketsEnabled, false);
});

void test("without a primetime game, a championship beats a playoff beats the rest", () => {
  const pick = (games: FeaturedCandidate[]) =>
    pickFeatured(games, none, noTrading)?.providerEventId;
  assert.equal(
    pick([
      game({ providerEventId: "plain", broadcast: "ESPN" }),
      game({ providerEventId: "semi", eventNote: "Semifinal" }),
      game({ providerEventId: "final", eventNote: "MLS Cup Final" }),
    ]),
    "final",
  );
  assert.equal(
    pick([
      game({ providerEventId: "plain", broadcast: "ESPN" }),
      game({ providerEventId: "four", eventNote: "Final Four" }),
    ]),
    "four",
  );
});

void test("ranked teams and a shared division count; a one-table league says nothing", () => {
  const twoRanked = must(
    pickFeatured(
      [
        game({ providerEventId: "one", homeRank: 3 }),
        game({ providerEventId: "two", homeRank: 5, awayRank: 9 }),
      ],
      none,
      noTrading,
    ),
  );
  assert.equal(twoRanked.providerEventId, "two");
  assert.deepEqual(twoRanked.reasons, ["both_ranked"]);
  assert.equal(twoRanked.home.rank, 5);

  const table = (groups: { name: string; teams: string[] }[]): LeagueStandings => ({
    leagueId: "nba",
    season: "2026-27",
    fetchedAt: 0,
    groups: groups.map((g) => ({
      name: g.name,
      rows: g.teams.map((team, i) => ({
        rank: i + 1,
        team,
        abbreviation: team.slice(0, 3),
        record: team === "A4" ? "4-1" : null,
        played: null,
        wins: null,
        losses: null,
        ties: null,
        otLosses: null,
        points: null,
        pct: null,
        gamesBehind: null,
        diff: null,
        streak: null,
      })),
    })),
  });
  const divisions = new Map([
    [
      "nba",
      table([
        { name: "Atlantic", teams: ["A1", "A2", "A3", "A4", "A5"] },
        { name: "Central", teams: ["C1", "C2", "C3", "C4", "C5"] },
      ]),
    ],
  ]);
  const picked = must(
    pickFeatured(
      [
        game({ providerEventId: "cross", homeTeam: "A5", awayTeam: "C5" }),
        game({ providerEventId: "inside", homeTeam: "A4", awayTeam: "A5" }),
      ],
      divisions,
      noTrading,
    ),
  );
  assert.equal(picked.providerEventId, "inside");
  assert.equal(picked.group, "Atlantic");
  assert.deepEqual(picked.reasons, ["same_group"]);
  // Each side carries its record from the stored table, when it has one.
  assert.equal(picked.home.record, "4-1");
  assert.equal("record" in picked.away, false);

  const top = must(
    pickFeatured(
      [
        game({ providerEventId: "low", homeTeam: "A5", awayTeam: "C5" }),
        game({ providerEventId: "top", homeTeam: "A1", awayTeam: "C2" }),
      ],
      divisions,
      noTrading,
    ),
  );
  assert.deepEqual(top.reasons, ["top_of_table"]);

  const oneTable = new Map([["nba", table([{ name: "League", teams: ["A1", "A2"] }])]]);
  assert.equal(
    pickFeatured([game({ homeTeam: "A1", awayTeam: "A2" })], oneTable, noTrading)?.reasons.includes(
      "same_group",
    ),
    false,
  );
});

void test("a conference table counts only by division where its rows carry one (P89)", () => {
  const row = (team: string, rank: number, division: string): StandingsRow => ({
    rank,
    team,
    abbreviation: team,
    record: null,
    played: null,
    wins: null,
    losses: null,
    ties: null,
    otLosses: null,
    points: null,
    pct: null,
    gamesBehind: null,
    diff: null,
    streak: null,
    division,
  });
  const west: LeagueStandings = {
    leagueId: "nhl",
    season: "2026-27",
    fetchedAt: 0,
    groups: [
      { name: "Eastern Conference", rows: [row("E1", 1, "Atlantic Division")] },
      {
        name: "Western Conference",
        rows: [
          row("P1", 4, "Pacific Division"),
          row("P2", 5, "Pacific Division"),
          row("C1", 6, "Central Division"),
        ],
      },
    ],
  };
  const tables = new Map([["nhl", west]]);
  const inDivision = must(
    pickFeatured([game({ leagueId: "nhl", homeTeam: "P1", awayTeam: "P2" })], tables, noTrading),
  );
  assert.deepEqual(inDivision.reasons, ["same_group"]);
  assert.equal(inDivision.group, "Pacific Division");
  // Same conference, different divisions: not a reason.
  const across = must(
    pickFeatured([game({ leagueId: "nhl", homeTeam: "P1", awayTeam: "C1" })], tables, noTrading),
  );
  assert.deepEqual(across.reasons, []);
  assert.equal(across.group, undefined);
});

void test("trading counts only with enough of it, and only as a later reason", () => {
  const trading = new Map([
    ["busy", { fills24h: MIN_FILLS_FOR_TRADING, volume24hRaw: 900n }],
    ["thin", { fills24h: MIN_FILLS_FOR_TRADING - 1, volume24hRaw: 99_999n }],
  ]);
  const picked = must(
    pickFeatured(
      [
        game({ providerEventId: "thin", leagueId: "nfl" }),
        game({ providerEventId: "busy", leagueId: "nfl" }),
      ],
      none,
      trading,
    ),
  );
  assert.equal(picked.providerEventId, "busy");
  assert.deepEqual(picked.reasons, ["most_traded"]);
  assert.equal(picked.marketsEnabled, true);
  // A primetime game still comes first.
  const prime = must(
    pickFeatured(
      [
        game({ providerEventId: "busy", leagueId: "nfl" }),
        game({ providerEventId: "night", broadcast: "TNT", startsAt: eastern(21) }),
      ],
      none,
      trading,
    ),
  );
  assert.equal(prime.providerEventId, "night");
});

void test("a live game shows its score and where it stands; facts only", () => {
  const picked = must(
    pickFeatured(
      [
        game({
          status: "in_progress",
          homeScore: 54,
          awayScore: 50,
          liveDetail: "End of 2nd",
          broadcast: "ESPN, ABC",
        }),
      ],
      none,
      noTrading,
    ),
  );
  assert.equal(picked.status, "in_progress");
  assert.equal(picked.home.score, 54);
  assert.equal(picked.liveDetail, "End of 2nd");
  assert.equal(picked.broadcast, "ESPN, ABC");
  assert.equal(/prob|odds|price|pick/i.test(JSON.stringify(picked)), false);
});

void test("ties go to more networks, then the later start", () => {
  const picked = must(
    pickFeatured(
      [
        game({ providerEventId: "early", broadcast: "ESPN, ABC", startsAt: eastern(13) }),
        game({ providerEventId: "late", broadcast: "ESPN, ABC", startsAt: eastern(16) }),
        game({ providerEventId: "one-network", broadcast: "ESPN", startsAt: eastern(17) }),
      ],
      none,
      noTrading,
    ),
  );
  assert.equal(picked.providerEventId, "late");
});

void test("the owner's league order: the NFL on Sunday, Monday and Thursday, then the NBA", () => {
  // Midnight Eastern on Mon 2026-12-14, Tue 12-15 and Thu 12-17.
  const day = (d: number) => Date.UTC(2026, 11, d, 5);
  assert.equal(readerWeekday(day(14)), 1);
  assert.equal(readerWeekday(day(15)), 2);
  const at = (d: number, h: number) => new Date(Date.UTC(2026, 11, d, h + 5));
  const slate = (d: number) => [
    // A primetime national NHL game would win on the old rules alone.
    game({
      leagueId: "nhl",
      providerEventId: "nhl",
      startsAt: at(d, 20),
      broadcast: "ESPN",
    }),
    game({ leagueId: "nba", providerEventId: "nba-early", startsAt: at(d, 13) }),
    game({ leagueId: "nba", providerEventId: "nba-tv", startsAt: at(d, 21), broadcast: "TNT" }),
    game({ leagueId: "nfl", providerEventId: "nfl", startsAt: at(d, 20) }),
  ];
  // Monday: the NFL game, though the NHL game is primetime on national TV.
  assert.equal(pickFeatured(slate(14), none, noTrading, day(14))?.providerEventId, "nfl");
  assert.equal(pickFeatured(slate(17), none, noTrading, day(17))?.providerEventId, "nfl");
  // Tuesday: an NFL game does not lead; the NBA does, its best game by the usual scoring.
  assert.equal(pickFeatured(slate(15), none, noTrading, day(15))?.providerEventId, "nba-tv");
  // Monday with no NFL game left to play: the NBA.
  const noNfl = slate(14).filter((g) => g.leagueId !== "nfl");
  assert.equal(pickFeatured(noNfl, none, noTrading, day(14))?.providerEventId, "nba-tv");
  // A finished NFL game does not count.
  const nflOver = slate(14).map((g) => (g.leagueId === "nfl" ? { ...g, status: "final" } : g));
  assert.equal(pickFeatured(nflOver, none, noTrading, day(14))?.providerEventId, "nba-tv");
  // Neither league plays: every league, as before.
  const neither = slate(14).filter((g) => g.leagueId === "nhl");
  assert.equal(pickFeatured(neither, none, noTrading, day(14))?.providerEventId, "nhl");
});

void test("a schedule league's game is offered as a market once its markets exist (D-183)", () => {
  const night = { leagueId: "nba", broadcast: "ESPN", startsAt: eastern(21) };
  // No market created yet: facts only, as the NBA was before any opened.
  assert.equal(
    must(pickFeatured([game({ ...night, providerEventId: "lal-min" })], none, noTrading))
      .marketsEnabled,
    false,
  );
  // Its home and away markets created: tradable, the same as the NFL.
  assert.equal(
    must(
      pickFeatured(
        [game({ ...night, providerEventId: "lal-min", hasMarket: true })],
        none,
        noTrading,
      ),
    ).marketsEnabled,
    true,
  );
});
