import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getGame,
  getLiveGameState,
  getTeamStats,
  getPlayerStats,
  getPlayerInjuryStatus,
  getRecentGames,
  getHeadToHead,
  getStandings,
  getPlayByPlay,
  publicTeamTotals,
  getMarketPrice,
  getMarketHistory,
  getMarketVolume,
  getMarketLiquidity,
  getMarketOverview,
  analyzeMarket,
} from "./agent-sports-tools.ts";
import type {
  EventRow,
  GamePlayRow,
  LeagueRow,
  MarketFillRow,
  MarketPriceRow,
  MarketRow,
  OpenInjuryRow,
  PlayerRow,
  SportsToolsDb,
  TeamRecordRow,
  TeamRow,
} from "./agent-sports-tools.ts";

/**
 * 039 — S-011..S-021: the sports-data tool suite over the canonical DB.
 *
 * Style: stub-env, no live database (the repo's test rule). The tools read
 * through the narrow `SportsToolsDb` seam, so these tests provide an
 * in-memory implementation over fixture rows whose filtering mirrors the
 * drizzle implementation method-for-method. Everything interesting —
 * fuzzy resolution + didYouMean, date windows, standings aggregation, the
 * honesty envelope (unavailable-vs-not_found), and the S-021 composition
 * flow — lives in the module under test.
 */

type R = Record<string, unknown>;
const asR = (v: unknown): R => v as R;
const asArr = (v: unknown): R[] => v as R[];

const NOW = new Date("2026-09-06T20:00:00Z");
const hours = (n: number): Date => new Date(NOW.getTime() + n * 3_600_000);
const days = (n: number): Date => new Date(NOW.getTime() + n * 86_400_000);

// ─── Fixtures ───────────────────────────────────────────────────────────────

interface InjuryFixture {
  id: string;
  playerId: string;
  teamId: string | null;
  status: string;
  description: string | null;
  reportedAt: Date;
  providerUpdatedAt: Date | null;
  resolvedAt: Date | null;
}

interface Fixtures {
  leagues: LeagueRow[];
  teams: TeamRow[];
  players: PlayerRow[];
  injuries: InjuryFixture[];
  events: EventRow[];
  markets: MarketRow[];
  prices: (MarketPriceRow & { marketId: string })[];
  fills: (MarketFillRow & { marketId: string })[];
  /** Task 041 — ingested tables. Absent in the base fixtures on purpose:
   *  the fallback paths are the base behavior, the preferred paths opt in. */
  plays?: (GamePlayRow & { eventId: string })[];
  teamRecords?: TeamRecordRow[];
  /** playerId → the season_stats jsonb. */
  seasonStats?: Record<string, unknown>;
}

const M0 = `0x${"a".repeat(64)}`;
const M1 = `0x${"c".repeat(64)}`;
const POOL = `0x${"b".repeat(64)}`;

function team(
  id: string,
  key: string,
  name: string,
  abbreviation: string,
  leagueId = "lg-nfl",
): TeamRow {
  return { id, leagueId, key, name, shortName: null, abbreviation };
}

function ev(
  id: string,
  home: TeamRow,
  away: TeamRow,
  startsAt: Date,
  status: string,
  homeScore: number | null = null,
  awayScore: number | null = null,
): EventRow {
  return {
    id,
    leagueId: home.leagueId,
    providerEventId: `pe-${id}`,
    homeTeam: home.name,
    awayTeam: away.name,
    homeTeamKey: home.key,
    awayTeamKey: away.key,
    homeTeamId: home.id,
    awayTeamId: away.id,
    startsAt,
    status,
    homeScore,
    awayScore,
    // Stated by the feed. Without it these early-September and August
    // dates are placed by the NFL calendar as preseason (game-snapshot.ts).
    seasonType: "regular",
  };
}

const ATL = team("t-atl", "nfl:ATL", "Atlanta Falcons", "ATL");
const NO = team("t-no", "nfl:NO", "New Orleans Saints", "NO");
const NYG = team("t-nyg", "nfl:NYG", "New York Giants", "NYG");
const NYJ = team("t-nyj", "nfl:NYJ", "New York Jets", "NYJ");

function fixtures(): Fixtures {
  const eLive = ev("e-live", ATL, NO, hours(-1), "in_progress", 14, 10);
  return {
    leagues: [{ id: "lg-nfl", slug: "nfl", name: "NFL" }],
    teams: [ATL, NO, NYG, NYJ],
    players: [
      {
        id: "p-qb",
        leagueId: "lg-nfl",
        teamId: "t-atl",
        name: "Kirk Prime",
        position: "QB",
        jerseyNumber: 8,
        status: "active",
      },
      {
        id: "p-wr",
        leagueId: "lg-nfl",
        teamId: "t-atl",
        name: "Dee Catchman",
        position: "WR",
        jerseyNumber: 17,
        status: "active",
      },
      {
        id: "p-smith-no",
        leagueId: "lg-nfl",
        teamId: "t-no",
        name: "Cam Smith",
        position: "CB",
        jerseyNumber: 21,
        status: "active",
      },
      {
        id: "p-smith-nyg",
        leagueId: "lg-nfl",
        teamId: "t-nyg",
        name: "Cam Smith",
        position: "S",
        jerseyNumber: 33,
        status: "active",
      },
    ],
    injuries: [
      {
        id: "i-open",
        playerId: "p-wr",
        teamId: "t-atl",
        status: "questionable",
        description: "hamstring",
        reportedAt: days(-2),
        providerUpdatedAt: days(-1),
        resolvedAt: null,
      },
      {
        id: "i-resolved",
        playerId: "p-qb",
        teamId: "t-atl",
        status: "probable",
        description: "rest",
        reportedAt: days(-20),
        providerUpdatedAt: null,
        resolvedAt: days(-15),
      },
    ],
    events: [
      eLive,
      ev("e-f1", ATL, NYG, days(-7), "final", 24, 17), // W (home)
      ev("e-f2", NO, ATL, days(-14), "final", 27, 20), // L (away)
      ev("e-f3", ATL, NO, days(-21), "final", 31, 13), // W (home)
      ev("e-f4", NYJ, ATL, days(-28), "final", 10, 21), // W (away)
      ev("e-sched", NO, ATL, days(7), "scheduled"),
    ],
    markets: [
      {
        marketId: M0,
        eventId: "e-live",
        marketType: "moneyline",
        outcomeIndex: 0,
        state: "OPEN",
        poolId: POOL,
        openingProbability: "0.62000",
      },
      {
        marketId: M1,
        eventId: "e-live",
        marketType: "moneyline",
        outcomeIndex: 1,
        state: "OPEN",
        poolId: null,
        openingProbability: "0.38000",
      },
    ],
    prices: [
      {
        marketId: M0,
        impliedProbability: "0.60000",
        source: "opening",
        liquidityRaw: null,
        capturedAt: hours(-2),
      },
      {
        marketId: M0,
        impliedProbability: "0.63000",
        source: "pool",
        liquidityRaw: "2500000000",
        capturedAt: hours(-1),
      },
      {
        marketId: M0,
        impliedProbability: "0.66000",
        source: "pool",
        liquidityRaw: null,
        capturedAt: hours(-0.5),
      },
    ],
    fills: [
      {
        marketId: M0,
        direction: "buy",
        tokensRaw: "150000000",
        usdcRaw: "100000000",
        createdAt: hours(-2),
      },
      {
        marketId: M0,
        direction: "buy",
        tokensRaw: "75000000",
        usdcRaw: "50000000",
        createdAt: hours(-3),
      },
      {
        marketId: M0,
        direction: "sell",
        tokensRaw: "45000000",
        usdcRaw: "30000000",
        createdAt: hours(-4),
      },
      {
        marketId: M0,
        direction: "buy",
        tokensRaw: "10000000",
        usdcRaw: "999000000",
        createdAt: hours(-48),
      },
    ],
  };
}

/** In-memory SportsToolsDb whose filters mirror the drizzle implementation. */
function makeFakeDb(f: Fixtures): SportsToolsDb {
  const byStartDesc = (a: EventRow, b: EventRow): number =>
    b.startsAt.getTime() - a.startsAt.getTime();
  const involvesTeam = (e: EventRow, t: TeamRow): boolean =>
    e.homeTeamId === t.id ||
    e.awayTeamId === t.id ||
    e.homeTeamKey === t.key ||
    e.awayTeamKey === t.key ||
    e.homeTeam === t.name ||
    e.awayTeam === t.name;
  const joinInjury = (i: InjuryFixture): OpenInjuryRow => {
    const p = f.players.find((x) => x.id === i.playerId) ?? null;
    return {
      id: i.id,
      playerId: i.playerId,
      teamId: i.teamId,
      status: i.status,
      description: i.description,
      reportedAt: i.reportedAt,
      providerUpdatedAt: i.providerUpdatedAt,
      playerName: p ? p.name : null,
      position: p ? p.position : null,
    };
  };
  return {
    listLeagues: () => Promise.resolve(f.leagues),
    listTeams: () => Promise.resolve(f.teams),
    listPlayers: () => Promise.resolve(f.players),
    listEventsForTeam: (t, limit) =>
      Promise.resolve(
        f.events
          .filter((e) => involvesTeam(e, t))
          .sort(byStartDesc)
          .slice(0, limit),
      ),
    listEventsForLeague: (leagueId, limit) =>
      Promise.resolve(
        f.events
          .filter((e) => e.leagueId === leagueId)
          .sort(byStartDesc)
          .slice(0, limit),
      ),
    getEventByProviderEventId: (pid) =>
      Promise.resolve(f.events.find((e) => e.providerEventId === pid) ?? null),
    hasAnyEvents: () => Promise.resolve(f.events.length > 0),
    listOpenInjuriesForTeam: (teamId) =>
      Promise.resolve(
        f.injuries
          .filter((i) => i.teamId === teamId && i.resolvedAt === null)
          .sort((a, b) => b.reportedAt.getTime() - a.reportedAt.getTime())
          .map(joinInjury),
      ),
    listOpenInjuriesForPlayer: (playerId) =>
      Promise.resolve(
        f.injuries
          .filter((i) => i.playerId === playerId && i.resolvedAt === null)
          .sort((a, b) => b.reportedAt.getTime() - a.reportedAt.getTime())
          .map(joinInjury),
      ),
    hasAnyInjuries: () => Promise.resolve(f.injuries.length > 0),
    listMarketsForEvent: (eventId) =>
      Promise.resolve(f.markets.filter((m) => m.eventId === eventId)),
    getMarket: (marketId) =>
      Promise.resolve(f.markets.find((m) => m.marketId === marketId) ?? null),
    listMarketPrices: (marketId, limit) =>
      Promise.resolve(
        f.prices
          .filter((p) => p.marketId === marketId)
          .sort((a, b) => b.capturedAt.getTime() - a.capturedAt.getTime())
          .slice(0, limit),
      ),
    listMarketFillsSince: (marketId, since) =>
      Promise.resolve(
        f.fills
          .filter((x) => x.marketId === marketId && x.createdAt.getTime() >= since.getTime())
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      ),
    listPlaysForEvent: (eventId, limit) =>
      Promise.resolve(
        (f.plays ?? [])
          .filter((p) => p.eventId === eventId)
          .sort((a, b) => b.sequence - a.sequence)
          .slice(0, limit),
      ),
    listTeamRecordsForTeam: (teamId) =>
      Promise.resolve((f.teamRecords ?? []).filter((r) => r.teamId === teamId)),
    listTeamRecordsForLeague: (leagueId) => {
      const teamIds = new Set(f.teams.filter((t) => t.leagueId === leagueId).map((t) => t.id));
      return Promise.resolve((f.teamRecords ?? []).filter((r) => teamIds.has(r.teamId)));
    },
    getPlayerSeasonStats: (playerId) => Promise.resolve((f.seasonStats ?? {})[playerId] ?? null),
  };
}

const db = makeFakeDb(fixtures());
const emptyDb = makeFakeDb({
  leagues: [],
  teams: [],
  players: [],
  injuries: [],
  events: [],
  markets: [],
  prices: [],
  fills: [],
});

// ─── Fuzzy resolution / did-you-mean ────────────────────────────────────────

void describe("sports tools — team/player resolution", () => {
  void it("resolves a nickname fragment to the canonical team", async () => {
    const res = asR(await getTeamStats(db, { team: "Falcons" }));
    assert.equal(res["status"], "ok");
    assert.equal(asR(res["team"])["name"], "Atlanta Falcons");
  });

  void it("returns didYouMean on an ambiguous team query — never a silent pick", async () => {
    const res = asR(await getTeamStats(db, { team: "New York" }));
    assert.equal(res["status"], "ambiguous");
    const names = asArr(res["didYouMean"]).map((c) => c["name"]);
    assert.deepEqual(names.toSorted(), ["New York Giants", "New York Jets"]);
  });

  void it("distinguishes not_found (no match) from unavailable (nothing ingested)", async () => {
    const miss = asR(await getTeamStats(db, { team: "Packers" }));
    assert.equal(miss["status"], "not_found");
    const empty = asR(await getTeamStats(emptyDb, { team: "Packers" }));
    assert.equal(empty["status"], "unavailable");
    assert.match(String(empty["reason"]), /not yet ingested/);
  });

  void it("returns didYouMean on an ambiguous player query", async () => {
    const res = asR(await getPlayerStats(db, { player: "Cam Smith" }));
    assert.equal(res["status"], "ambiguous");
    assert.equal(asArr(res["didYouMean"]).length, 2);
  });

  void it("disambiguates a player by team", async () => {
    const res = asR(await getPlayerStats(db, { player: "Cam Smith", team: "Saints" }));
    assert.equal(res["status"], "ok");
    assert.equal(asR(res["player"])["team"], "New Orleans Saints");
  });

  void it("rejects an unknown league with the known slugs", async () => {
    const res = asR(await getTeamStats(db, { team: "Falcons", league: "xfl" }));
    assert.equal(res["status"], "not_found");
    assert.deepEqual(res["knownLeagues"], ["nfl"]);
  });
});

// ─── S-011 get_game ─────────────────────────────────────────────────────────

void describe("get_game (S-011)", () => {
  void it("prefers the in-progress game and returns opponent, side, and marketIds", async () => {
    const res = asR(await getGame(db, { team: "Falcons" }, NOW));
    assert.equal(res["status"], "ok");
    assert.equal(asR(res["game"])["status"], "in_progress");
    assert.equal(res["teamSide"], "home");
    assert.equal(asR(res["opponent"])["name"], "New Orleans Saints");
    const markets = asArr(res["markets"]);
    assert.equal(markets.length, 2);
    assert.deepEqual(markets.map((m) => m["marketId"]).toSorted(), [M0, M1].toSorted());
    assert.equal(
      markets.find((m) => m["outcomeIndex"] === 0)?.["outcomeLabel"],
      "Atlanta Falcons to win",
    );
  });

  void it("selects by date window when a date is given", async () => {
    const res = asR(await getGame(db, { team: "Falcons", date: "2026-08-30", windowDays: 2 }, NOW));
    assert.equal(res["status"], "ok");
    assert.equal(asR(res["game"])["eventId"], "e-f1");
  });

  void it("reports not_found with the nearest game when the window is empty", async () => {
    const res = asR(await getGame(db, { team: "Falcons", date: "2026-06-01", windowDays: 3 }, NOW));
    assert.equal(res["status"], "not_found");
    assert.ok(res["nearestGame"]);
  });

  void it("is unavailable (not yet ingested) when no events exist at all", async () => {
    const res = asR(await getGame(emptyDb, { team: "Falcons" }, NOW));
    assert.equal(res["status"], "unavailable");
    assert.match(String(res["reason"]), /not yet ingested/);
  });

  void it("rejects malformed input at the boundary", async () => {
    await assert.rejects(getGame(db, { team: "Falcons", date: "yesterday" }, NOW), /YYYY-MM-DD/);
    await assert.rejects(getGame(db, { team: "Falcons", surprise: 1 }, NOW), /invalid input/);
  });
});

// ─── S-012 get_live_game_state ──────────────────────────────────────────────

void describe("get_live_game_state (S-012)", () => {
  void it("returns the stored score and reports unstored fields absent, never invented", async () => {
    const res = asR(await getLiveGameState(db, { team: "Falcons" }));
    assert.equal(res["status"], "ok");
    assert.deepEqual(res["score"], { home: 14, away: 10 });
    assert.equal(res["period"], null);
    assert.equal(res["clock"], null);
    assert.equal(res["possession"], null);
    const missing = asR(res["fieldsNotStored"]);
    for (const field of ["period", "clock", "possession"]) {
      assert.match(String(missing[field]), /not yet ingested — no plays ingested/);
    }
    // Task 118 — no poll time stored: the score's time is null, never guessed.
    assert.equal(res["scoreAsOf"], null);
  });

  void it("Task 118 — states when the score was last polled", async () => {
    const f = fixtures();
    const polled = new Date("2026-12-10T02:40:00.000Z");
    const withPoll = makeFakeDb({
      ...f,
      events: f.events.map((e) => (e.id === "e-live" ? { ...e, lastPolledAt: polled } : e)),
    });
    const res = asR(await getLiveGameState(withPoll, { team: "Falcons" }));
    assert.equal(res["scoreAsOf"], polled.toISOString());
  });

  void it("serves period/clock/possession from the latest ingested play (task 041)", async () => {
    const withPlays = makeFakeDb({
      ...fixtures(),
      plays: [
        {
          eventId: "e-live",
          sequence: 1_698_611_000_000,
          period: 1,
          clock: "10:12",
          playType: "rush",
          description: "K.Prime rushes for 4 yards",
          teamKey: "nfl:ATL",
          scoringPlay: false,
          homeScore: 7,
          awayScore: 3,
          detail: {},
        },
        {
          eventId: "e-live",
          sequence: 1_698_611_137_531, // latest play wins
          period: 2,
          clock: "12:34",
          playType: "pass",
          description: "K.Prime passes deep to D.Catchman",
          teamKey: "nfl:ATL",
          scoringPlay: true,
          homeScore: 14,
          awayScore: 10,
          detail: { possessionAfter: "nfl:NO" },
        },
      ],
    });
    const res = asR(await getLiveGameState(withPlays, { team: "Falcons" }));
    assert.equal(res["status"], "ok");
    assert.equal(res["period"], 2);
    assert.equal(res["clock"], "12:34");
    // Possession is the ball AFTER the latest play (end_situation).
    assert.equal(res["possession"], "nfl:NO");
    assert.match(String(res["liveStateSource"]), /latest ingested play/);
    assert.equal(res["fieldsNotStored"], undefined);
  });

  void it("is not_found (with the latest game) when the team has no live game", async () => {
    const res = asR(await getLiveGameState(db, { team: "Giants" }));
    assert.equal(res["status"], "not_found");
    assert.ok(res["latestGame"]);
  });

  void it("is not_found for a known but non-live providerEventId", async () => {
    const res = asR(await getLiveGameState(db, { providerEventId: "pe-e-f1" }));
    assert.equal(res["status"], "not_found");
    assert.match(String(res["note"]), /status: final/);
  });

  void it("requires team or providerEventId", async () => {
    await assert.rejects(getLiveGameState(db, {}), /provide `team` or `providerEventId`/);
  });
});

// ─── S-013 / S-014 team + player stats ──────────────────────────────────────

/** A Falcons team_records snapshot for the preferred-source tests. */
function falconsRecord(overrides: Partial<TeamRecordRow> = {}): TeamRecordRow {
  return {
    teamId: "t-atl",
    season: "2026",
    seasonType: "regular",
    wins: 11,
    losses: 6,
    ties: 0,
    divisionRank: 1,
    conferenceRank: 3,
    pointsFor: 410,
    pointsAgainst: 333,
    streak: "W3",
    homeRecord: "6-2",
    awayRecord: "5-4",
    stats: { win_pct: 0.647, home_wins: 6, home_losses: 2, road_wins: 5, road_losses: 4 },
    updatedAt: hours(-4),
    ...overrides,
  };
}

void describe("get_team_stats / get_player_stats (S-013/S-014)", () => {
  void it("prefers the ingested standings snapshot: official record + detailed stats (task 041)", async () => {
    const withRecords = makeFakeDb({ ...fixtures(), teamRecords: [falconsRecord()] });
    const res = asR(await getTeamStats(withRecords, { team: "Falcons" }));
    assert.equal(res["status"], "ok");
    assert.match(String(res["recordSource"]), /team_records/);
    const record = asR(res["record"]);
    assert.equal(record["wins"], 11);
    assert.equal(record["losses"], 6);
    assert.equal(record["divisionRank"], 1);
    assert.equal(record["streak"], "W3");
    assert.equal(record["homeRecord"], "6-2");
    assert.equal(record["awayRecord"], "5-4");
    const detailed = asR(res["detailedStats"]);
    assert.equal(detailed["status"], "ok");
    assert.deepEqual(asR(detailed["stats"])["win_pct"], 0.647);
    // The derived record is gone — the official snapshot is the answer.
    assert.equal(res["derivedRecord"], undefined);
  });

  void it("picks the latest season's regular snapshot when several exist", async () => {
    const withRecords = makeFakeDb({
      ...fixtures(),
      teamRecords: [
        falconsRecord({ season: "2025", wins: 8 }),
        falconsRecord({ season: "2026", seasonType: "preseason", wins: 2 }),
        falconsRecord({ season: "2026", seasonType: "regular", wins: 11 }),
      ],
    });
    const res = asR(await getTeamStats(withRecords, { team: "Falcons" }));
    const record = asR(res["record"]);
    assert.equal(record["season"], "2026");
    assert.equal(record["seasonType"], "regular");
    assert.equal(record["wins"], 11);
  });

  void it("marks detailedStats unavailable when the snapshot carries no aggregates", async () => {
    const withRecords = makeFakeDb({ ...fixtures(), teamRecords: [falconsRecord({ stats: {} })] });
    const res = asR(await getTeamStats(withRecords, { team: "Falcons" }));
    assert.equal(asR(res["record"])["wins"], 11);
    const detailed = asR(res["detailedStats"]);
    assert.equal(detailed["status"], "unavailable");
    assert.match(String(detailed["reason"]), /no stat aggregates/);
  });

  void it("derives the record from finished games and marks detailed stats unavailable", async () => {
    const res = asR(await getTeamStats(db, { team: "Falcons" }));
    assert.equal(res["status"], "ok");
    assert.deepEqual(res["derivedRecord"], {
      wins: 3,
      losses: 1,
      ties: 0,
      pointsFor: 96,
      pointsAgainst: 67,
      gamesCounted: 4,
      season: "2026",
      seasonType: "regular",
    });
    const detailed = asR(res["detailedStats"]);
    assert.equal(detailed["status"], "unavailable");
    assert.match(String(detailed["reason"]), /not yet ingested/);
  });

  void it("returns the player identity with stats structurally unavailable", async () => {
    const res = asR(await getPlayerStats(db, { player: "Kirk Prime" }));
    assert.equal(res["status"], "ok");
    const p = asR(res["player"]);
    assert.equal(p["position"], "QB");
    assert.equal(p["team"], "Atlanta Falcons");
    assert.equal(asR(res["stats"])["status"], "unavailable");
  });

  void it("serves players.season_stats when present, filtered by season (task 041)", async () => {
    const withStats = makeFakeDb({
      ...fixtures(),
      seasonStats: {
        "p-qb": {
          "2025": { passing_yards: 3900, passing_touchdowns: 27 },
          "2026": { passing_yards: 1200, passing_touchdowns: 9 },
        },
      },
    });
    const all = asR(await getPlayerStats(withStats, { player: "Kirk Prime" }));
    const stats = asR(all["stats"]);
    assert.equal(stats["status"], "ok");
    assert.deepEqual(Object.keys(asR(stats["seasons"])).toSorted(), ["2025", "2026"]);

    const one = asR(await getPlayerStats(withStats, { player: "Kirk Prime", season: "2026" }));
    const oneStats = asR(one["stats"]);
    assert.equal(oneStats["status"], "ok");
    assert.deepEqual(asR(oneStats["seasons"]), {
      "2026": { passing_yards: 1200, passing_touchdowns: 9 },
    });

    // A season with no entry is an honest unavailable, never zeros.
    const missing = asR(await getPlayerStats(withStats, { player: "Kirk Prime", season: "2019" }));
    assert.equal(asR(missing["stats"])["status"], "unavailable");
    assert.match(String(asR(missing["stats"])["reason"]), /2019/);
  });

  void it("is unavailable when the players table has not been ingested", async () => {
    const res = asR(await getPlayerStats(emptyDb, { player: "Kirk Prime" }));
    assert.equal(res["status"], "unavailable");
  });
});

// ─── S-015 injuries ─────────────────────────────────────────────────────────

void describe("get_player_injury_status (S-015)", () => {
  void it("lists only OPEN reports for a team", async () => {
    const res = asR(await getPlayerInjuryStatus(db, { team: "Falcons" }));
    assert.equal(res["status"], "ok");
    const rows = asArr(res["openInjuries"]);
    assert.equal(rows.length, 1);
    assert.equal(rows.at(0)?.["player"], "Dee Catchman");
    assert.equal(rows.at(0)?.["status"], "questionable");
  });

  void it("distinguishes 'not listed' from 'feed not ingested'", async () => {
    const listedClean = asR(await getPlayerInjuryStatus(db, { player: "Kirk Prime" }));
    assert.equal(listedClean["status"], "ok");
    assert.deepEqual(listedClean["openInjuries"], []);
    assert.match(String(listedClean["note"]), /not currently listed/);

    const noFeed = makeFakeDb({ ...fixtures(), injuries: [] });
    const pending = asR(await getPlayerInjuryStatus(noFeed, { player: "Kirk Prime" }));
    assert.equal(pending["status"], "ok");
    assert.match(String(pending["note"]), /not yet ingested/);
    assert.match(String(pending["note"]), /NOT evidence/);
  });

  void it("requires player or team", async () => {
    await assert.rejects(getPlayerInjuryStatus(db, {}), /provide `player` or `team`/);
  });
});

// ─── S-016 / S-017 recent form + head-to-head ───────────────────────────────

void describe("get_recent_games / get_head_to_head (S-016/S-017)", () => {
  void it("lists finished games newest-first with W/L results from the team's perspective", async () => {
    const res = asR(await getRecentGames(db, { team: "Falcons", limit: 3 }));
    assert.equal(res["status"], "ok");
    const games = asArr(res["games"]);
    assert.equal(games.length, 3);
    assert.deepEqual(
      games.map((g) => g["result"]),
      ["W", "L", "W"],
    );
    assert.equal(games.at(0)?.["opponent"], "New York Giants");
  });

  void it("summarizes finished meetings between two teams", async () => {
    const res = asR(await getHeadToHead(db, { teamA: "Falcons", teamB: "Saints" }));
    assert.equal(res["status"], "ok");
    const summary = asR(res["summary"]);
    assert.equal(summary["Atlanta Falcons"], 1);
    assert.equal(summary["New Orleans Saints"], 1);
    assert.equal(summary["ties"], 0);
    assert.equal(asArr(res["games"]).length, 2);
  });

  void it("answers from the record on file when the two have no meeting this season", async () => {
    const res = asR(await getHeadToHead(db, { teamA: "Saints", teamB: "Jets" }));
    assert.equal(res["status"], "ok");
    const history = asR(res["history"]);
    assert.equal(history["fromSeason"], 1999);
    const record = asR(history["record"]);
    assert.deepEqual(asArr(res["games"]), []);
    assert.equal(
      Number(record["New Orleans Saints"]) +
        Number(record["New York Jets"]) +
        Number(record["ties"]),
      record["meetings"],
    );
    assert.ok(Number(record["meetings"]) > 0);
    const last = asArr(history["lastMeetings"]);
    assert.ok(last.length > 0 && last.length <= 5);
    assert.match(String(asR(last[0])["date"]), /^\d{4}-\d{2}-\d{2}$/);
  });

  void it("rejects a head-to-head of a team against itself", async () => {
    await assert.rejects(getHeadToHead(db, { teamA: "Falcons", teamB: "Atlanta" }), /same team/);
  });
});

// ─── S-018 standings ────────────────────────────────────────────────────────

void describe("get_standings (S-018)", () => {
  void it("prefers the ingested official snapshot with ranks and staleness (task 041)", async () => {
    const withRecords = makeFakeDb({
      ...fixtures(),
      teamRecords: [
        falconsRecord(),
        falconsRecord({ teamId: "t-no", wins: 9, losses: 8, divisionRank: 2, streak: "L1" }),
      ],
    });
    const res = asR(await getStandings(withRecords, {}));
    assert.equal(res["status"], "ok");
    assert.match(String(res["note"]), /team_records/);
    const league = asR(asArr(res["leagues"]).at(0));
    assert.equal(league["source"], "team_records");
    assert.equal(league["season"], "2026");
    assert.equal(league["seasonType"], "regular");
    assert.ok(league["asOf"]);
    const rows = asArr(league["standings"]);
    assert.equal(rows.at(0)?.["team"], "Atlanta Falcons"); // divisionRank 1
    assert.equal(rows.at(0)?.["divisionRank"], 1);
    assert.equal(rows.at(0)?.["streak"], "W3");
    assert.equal(rows.at(1)?.["team"], "New Orleans Saints");
  });

  void it("derives a sorted table from finished games and says it is derived", async () => {
    const res = asR(await getStandings(db, {}));
    assert.equal(res["status"], "ok");
    assert.match(String(res["note"]), /aggregated from finished games/);
    const league = asR(asArr(res["leagues"]).at(0));
    assert.equal(league["league"], "nfl");
    assert.equal(league["source"], "derived");
    const rows = asArr(league["standings"]);
    assert.equal(rows.at(0)?.["team"], "Atlanta Falcons");
    assert.equal(rows.at(0)?.["wins"], 3);
    assert.equal(rows.at(0)?.["winPct"], 0.75);
    assert.equal(rows.at(1)?.["team"], "New Orleans Saints");
  });

  void it("is unavailable when no finished games exist to derive from", async () => {
    const noFinals = makeFakeDb({
      ...fixtures(),
      events: fixtures().events.filter((e) => e.status !== "final"),
    });
    const res = asR(await getStandings(noFinals, {}));
    assert.equal(res["status"], "unavailable");
    assert.match(String(res["reason"]), /not yet ingested/);
  });
});

// ─── S-019 play-by-play ─────────────────────────────────────────────────────

void describe("get_play_by_play (S-019)", () => {
  void it("is a structured unavailable (with the game echoed) while no plays are ingested", async () => {
    const res = asR(await getPlayByPlay(db, { team: "Falcons" }));
    assert.equal(res["status"], "unavailable");
    assert.match(String(res["reason"]), /not yet ingested/);
    assert.equal(res["plays"], null);
    assert.ok(res["game"]);
    // The team query resolves to the live game, where plays would be.
    assert.equal(asR(res["game"])["status"], "in_progress");
  });

  void it("serves ingested plays newest-first with running scores (task 041)", async () => {
    const withPlays = makeFakeDb({
      ...fixtures(),
      plays: [
        {
          eventId: "e-live",
          sequence: 1_698_611_000_000,
          period: 1,
          clock: "10:12",
          playType: "rush",
          description: "K.Prime rushes for 4 yards",
          teamKey: "nfl:ATL",
          scoringPlay: false,
          homeScore: 7,
          awayScore: 3,
          detail: {},
        },
        {
          eventId: "e-live",
          sequence: 1_698_611_137_531,
          period: 2,
          clock: "12:34",
          playType: "pass",
          description: "K.Prime passes deep to D.Catchman for a touchdown",
          teamKey: "nfl:ATL",
          scoringPlay: true,
          homeScore: 14,
          awayScore: 10,
          detail: { possessionAfter: "nfl:NO" },
        },
      ],
    });
    const res = asR(await getPlayByPlay(withPlays, { team: "Falcons" }));
    assert.equal(res["status"], "ok");
    assert.equal(res["count"], 2);
    const plays = asArr(res["plays"]);
    // Newest first — the epoch-ms-scale provider sequence orders them.
    assert.equal(plays.at(0)?.["sequence"], 1_698_611_137_531);
    assert.equal(plays.at(0)?.["playType"], "pass");
    assert.equal(plays.at(0)?.["scoringPlay"], true);
    assert.deepEqual([plays.at(0)?.["homeScore"], plays.at(0)?.["awayScore"]], [14, 10]);
    assert.equal(plays.at(1)?.["playType"], "rush");

    // limit is honored.
    const limited = asR(await getPlayByPlay(withPlays, { team: "Falcons", limit: 1 }));
    assert.equal(limited["count"], 1);
  });

  void it("lists every score and turnover oldest first, even when the latest plays leave them out (2026-12-08)", async () => {
    // Seattle 36, Dallas 10: a second-quarter strip sack, an own-team
    // fumble recovery that is not a turnover, and two fourth-quarter
    // interceptions. With limit 1 only the last play is in `plays`.
    const row = (
      sequence: number,
      period: number,
      clock: string,
      playType: string,
      score: [number, number],
      detail: Record<string, unknown> = {},
      scoringPlay = false,
    ): GamePlayRow & { eventId: string } => ({
      eventId: "e-live",
      sequence,
      period,
      clock,
      playType,
      description: playType,
      teamKey: "nfl:ATL",
      scoringPlay,
      homeScore: score[0],
      awayScore: score[1],
      detail,
    });
    const withPlays = makeFakeDb({
      ...fixtures(),
      plays: [
        row(100, 1, "14:00", "Passing Touchdown", [0, 7], {}, true),
        row(200, 2, "8:50", "Sack Opp Fumble Recovery", [14, 10], { turnover: true }),
        row(300, 2, "0:42", "Fumble Recovery (Own)", [27, 10]),
        row(400, 4, "13:39", "Pass Interception Return", [30, 10], { turnover: true }),
        row(500, 4, "6:27", "Pass Interception Return", [33, 10], { turnover: true }),
        row(600, 4, "2:00", "Field Goal Good", [36, 10], {}, true),
        row(700, 4, "0:00", "End of Game", [36, 10]),
      ],
    });
    const res = asR(await getPlayByPlay(withPlays, { team: "Falcons", limit: 1 }));
    assert.equal(res["count"], 1);
    assert.deepEqual(
      asArr(res["keyPlays"]).map((p) => [p["kind"], p["period"], p["clock"]]),
      [
        ["score", 1, "14:00"],
        ["turnover", 2, "8:50"],
        ["turnover", 4, "13:39"],
        ["turnover", 4, "6:27"],
        ["score", 4, "2:00"],
      ],
    );
    // 2026-12-09: the account said "two more picks" after the first
    // fourth-quarter interception; the counts say there was one more.
    assert.deepEqual(res["keyPlayCounts"], [
      { period: 1, scores: 1, turnovers: 0 },
      { period: 2, scores: 0, turnovers: 1 },
      { period: 4, scores: 1, turnovers: 2 },
    ]);
  });

  void it("reads one quarter start to finish, with the score by quarter and the drives", async () => {
    const play = (
      sequence: number,
      period: number,
      clock: string,
      playType: string,
      teamKey: string,
      score: [number, number],
      detail: Record<string, unknown>,
      scoringPlay = false,
    ): GamePlayRow & { eventId: string } => ({
      eventId: "e-live",
      sequence,
      period,
      clock,
      playType,
      description: `${playType} at ${clock}`,
      teamKey,
      scoringPlay,
      homeScore: score[0],
      awayScore: score[1],
      detail,
    });
    const down = (driveId: string, n: number, at: string, yards: number) => ({
      driveId,
      down: n,
      distance: 10,
      fieldPosition: at,
      yards,
    });
    const withPlays = makeFakeDb({
      ...fixtures(),
      plays: [
        play(100, 1, "15:00", "Kickoff", "nfl:ATL", [0, 0], { driveId: "d1", yards: 25 }),
        play(200, 1, "14:55", "Rush", "nfl:NO", [0, 0], down("d1", 1, "NO 25", 6)),
        play(300, 1, "14:20", "Punt", "nfl:NO", [0, 0], down("d1", 4, "NO 31", 0)),
        play(400, 1, "14:10", "Pass Reception", "nfl:ATL", [0, 0], down("d2", 1, "ATL 30", 40)),
        play(500, 1, "13:30", "Timeout", "nfl:ATL", [0, 0], { driveId: "d2" }),
        play(
          600,
          1,
          "13:30",
          "Passing Touchdown",
          "nfl:ATL",
          [7, 0],
          down("d2", 1, "NO 30", 30),
          true,
        ),
        play(700, 1, "0:00", "End Period", "nfl:ATL", [7, 0], { driveId: "d3" }),
        play(800, 2, "15:00", "Rush", "nfl:NO", [7, 0], down("d3", 2, "NO 40", 3)),
        play(
          900,
          2,
          "9:00",
          "Field Goal Good",
          "nfl:NO",
          [7, 3],
          down("d3", 4, "ATL 20", 38),
          true,
        ),
      ],
    });

    const q1 = asR(await getPlayByPlay(withPlays, { team: "Falcons", period: 1 }));
    assert.equal(q1["status"], "ok");
    assert.equal(q1["order"], "oldest first");
    assert.equal(q1["playsInPeriod"], 7);
    const plays = asArr(q1["plays"]);
    assert.deepEqual(
      plays.map((p) => p["sequence"]),
      [100, 200, 300, 400, 500, 600, 700],
    );
    assert.deepEqual(
      [plays.at(1)?.["down"], plays.at(1)?.["fieldPosition"], plays.at(1)?.["yards"]],
      [1, "NO 25", 6],
    );
    // A kickoff has no down: the field is absent, not zero.
    assert.equal("down" in (plays.at(0) ?? {}), false);

    // The score by quarter covers the whole game, whichever quarter was asked.
    const quarters = asArr(q1["quarters"]);
    assert.deepEqual(quarters.at(0)?.["pointsInPeriod"], { home: 7, away: 0 });
    assert.deepEqual(quarters.at(1)?.["pointsInPeriod"], { home: 0, away: 3 });
    assert.deepEqual(quarters.at(1)?.["scoreAtEnd"], { home: 7, away: 3 });
    assert.equal(quarters.at(0)?.["inProgress"], false);
    assert.equal(quarters.at(1)?.["inProgress"], true);
    // Timeouts and the end of the period are not plays.
    assert.equal(quarters.at(0)?.["plays"], 5);

    // Drives: the offense is whoever snaps on a down, not the kicking team.
    const drives = asArr(q1["drives"]);
    assert.equal(drives.length, 2);
    assert.equal(drives.at(0)?.["team"], "nfl:NO");
    assert.equal(drives.at(0)?.["startFieldPosition"], "NO 25");
    // One snap from scrimmage: the punt is not counted, as on a drive chart.
    assert.equal(drives.at(0)?.["plays"], 1);
    assert.equal(asR(drives.at(0)?.["lastPlay"])["playType"], "Punt");
    assert.equal(drives.at(0)?.["scored"], false);
    assert.equal(drives.at(1)?.["team"], "nfl:ATL");
    assert.equal(drives.at(1)?.["scored"], true);

    // A quarter not played yet is unavailable, with the quarters so far.
    const q4 = asR(await getPlayByPlay(withPlays, { team: "Falcons", period: 4 }));
    assert.equal(q4["status"], "unavailable");
    assert.equal(asArr(q4["quarters"]).length, 2);

    // Without a period: latest first, the whole game's drives.
    const whole = asR(await getPlayByPlay(withPlays, { team: "Falcons", limit: 2 }));
    assert.equal(whole["order"], "newest first");
    assert.equal(whole["count"], 2);
    assert.equal(whole["playsStored"], 9);
    assert.equal(asArr(whole["drives"]).length, 3);
  });

  void it("gives each team's totals for the game so far, and null when none is stored", () => {
    const event = fixtures().events.find((e) => e.id === "e-live");
    assert.ok(event);
    assert.equal(publicTeamTotals(event), null);
    assert.equal(publicTeamTotals({ ...event, teamTotals: { home: {}, away: {} } }), null);
    assert.equal(publicTeamTotals({ ...event, teamTotals: "nonsense" }), null);

    const totals = publicTeamTotals({
      ...event,
      teamTotals: {
        provider: "espn",
        fetchedAt: Date.UTC(2026, 11, 4, 1, 58),
        home: { firstDowns: "5", possessionTime: "7:59", thirdDownEff: "2-4", unlisted: "x" },
        away: { firstDowns: "5", possessionTime: "7:01", totalYards: 92 },
      },
    });
    assert.ok(totals);
    assert.equal(totals["asOf"], "2026-12-04T01:58:00.000Z");
    assert.match(String(totals["covers"]), /whole game/);
    assert.deepEqual(totals["home"], {
      team: event.homeTeam,
      firstDowns: "5",
      timeOfPossession: "7:59",
      thirdDowns: "2-4",
    });
    // A value that is not text is left out, never coerced.
    assert.deepEqual(totals["away"], {
      team: event.awayTeam,
      firstDowns: "5",
      timeOfPossession: "7:01",
    });
  });

  void it("resolves by providerEventId and distinguishes unknown game from playless game", async () => {
    const res = asR(await getPlayByPlay(db, { providerEventId: "pe-e-f1" }));
    assert.equal(res["status"], "unavailable"); // known game, no plays stored
    const miss = asR(await getPlayByPlay(db, { providerEventId: "pe-nope" }));
    assert.equal(miss["status"], "not_found");
  });
});

// ─── S-020 market tools ─────────────────────────────────────────────────────

void describe("market tools (S-020)", () => {
  void it("get_market_price returns the latest capture with bps and age", async () => {
    const res = asR(await getMarketPrice(db, { marketId: M0 }, NOW));
    assert.equal(res["status"], "ok");
    assert.equal(res["impliedProbability"], 0.66);
    assert.equal(res["impliedProbabilityBps"], 6600);
    assert.equal(res["source"], "pool");
    assert.equal(res["ageSeconds"], 1800);
  });

  void it("get_market_price distinguishes unknown market from no captures yet", async () => {
    const miss = asR(await getMarketPrice(db, { marketId: `0x${"9".repeat(64)}` }, NOW));
    assert.equal(miss["status"], "not_found");
    const noCapture = asR(await getMarketPrice(db, { marketId: M1 }, NOW));
    assert.equal(noCapture["status"], "unavailable");
    assert.match(String(noCapture["reason"]), /not yet ingested/);
    assert.equal(asR(noCapture["market"])["openingProbability"], 0.38);
  });

  void it("get_market_history returns the series oldest-first with the window change", async () => {
    const res = asR(await getMarketHistory(db, { marketId: M0 }));
    assert.equal(res["status"], "ok");
    const points = asArr(res["points"]);
    assert.deepEqual(
      points.map((p) => p["impliedProbability"]),
      [0.6, 0.63, 0.66],
    );
    assert.equal(res["changeOverWindow"], 0.06);
  });

  void it("get_market_volume aggregates fills inside the window only", async () => {
    const res = asR(await getMarketVolume(db, { marketId: M0, windowHours: 24 }, NOW));
    assert.equal(res["status"], "ok");
    assert.equal(res["trades"], 3); // the 48h-old fill is excluded
    assert.equal(res["buys"], 2);
    assert.equal(res["sells"], 1);
    assert.equal(res["buyVolumeUsdc"], 150);
    assert.equal(res["sellVolumeUsdc"], 30);
    assert.equal(res["totalVolumeUsdc"], 180);
  });

  void it("get_market_volume states the ambiguity of zero fills instead of inventing meaning", async () => {
    const res = asR(await getMarketVolume(db, { marketId: M1, windowHours: 24 }, NOW));
    assert.equal(res["status"], "ok");
    assert.equal(res["trades"], 0);
    assert.match(String(res["note"]), /no trading or indexing still pending/);
  });

  void it("get_market_liquidity is a graceful null before pool deployment", async () => {
    const res = asR(await getMarketLiquidity(db, { marketId: M1 }));
    assert.equal(res["status"], "ok");
    assert.equal(res["poolDeployed"], false);
    assert.equal(res["liquidityUsdc"], null);
    assert.match(String(res["note"]), /not deployed/);
  });

  void it("get_market_liquidity reads the latest capture that recorded depth", async () => {
    const res = asR(await getMarketLiquidity(db, { marketId: M0 }));
    assert.equal(res["status"], "ok");
    assert.equal(res["poolDeployed"], true);
    assert.equal(res["liquidityUsdc"], 2500);
  });

  void it("rejects malformed market ids at the boundary", async () => {
    await assert.rejects(getMarketPrice(db, { marketId: "market-1" }), /66-char/);
    await assert.rejects(getMarketHistory(db, { marketId: M0, limit: 0 }), /invalid input/);
  });
});

// ─── S-021 composition test ─────────────────────────────────────────────────

void describe("S-021 — 'Should I buy the Falcons YES contract?' composition", () => {
  void it("composes the full analysis from the single user identifier 'Falcons'", async () => {
    // The ONLY user-supplied identifier in this whole flow:
    const USER_INPUT = "Falcons";

    // 1. Find the game — event, side, opponent, and marketIds all come back.
    const game = asR(await getGame(db, { team: USER_INPUT }, NOW));
    assert.equal(game["status"], "ok");
    assert.equal(asR(game["game"])["status"], "in_progress");

    // 2. Opponent comes from the tool result, not the user.
    const opponent = String(asR(game["opponent"])["name"]);
    assert.equal(opponent, "New Orleans Saints");

    // The Falcons YES market (outcomeIndex 0 = the team's side is home here).
    const falconsMarket = asArr(game["markets"]).find((m) => m["outcomeIndex"] === 0);
    assert.ok(falconsMarket, "get_game must hand back the Falcons market");
    const marketId = String(falconsMarket["marketId"]);

    // 3. Live state — score present, unstored fields honestly absent.
    const live = asR(await getLiveGameState(db, { team: USER_INPUT }));
    assert.equal(live["status"], "ok");
    assert.deepEqual(live["score"], { home: 14, away: 10 });
    assert.equal(live["period"], null);

    // 4. Injuries — our side and the opponent's (name from step 2).
    const ourInjuries = asR(await getPlayerInjuryStatus(db, { team: USER_INPUT }));
    assert.equal(ourInjuries["status"], "ok");
    assert.equal(asArr(ourInjuries["openInjuries"]).length, 1);
    const theirInjuries = asR(await getPlayerInjuryStatus(db, { team: opponent }));
    assert.equal(theirInjuries["status"], "ok");
    assert.deepEqual(theirInjuries["openInjuries"], []);

    // 5. Recent form.
    const recent = asR(await getRecentGames(db, { team: USER_INPUT, limit: 5 }));
    assert.equal(recent["status"], "ok");
    assert.equal(asArr(recent["games"]).length, 4);

    // 6. Head-to-head vs the tool-derived opponent.
    const h2h = asR(await getHeadToHead(db, { teamA: USER_INPUT, teamB: opponent }));
    assert.equal(h2h["status"], "ok");
    assert.equal(asArr(h2h["games"]).length, 2);

    // 7-9. Market read chain, all keyed by the marketId from step 1.
    const price = asR(await getMarketPrice(db, { marketId }, NOW));
    assert.equal(price["status"], "ok");
    assert.equal(price["impliedProbabilityBps"], 6600);

    const liquidity = asR(await getMarketLiquidity(db, { marketId }));
    assert.equal(liquidity["status"], "ok");
    assert.equal(liquidity["liquidityUsdc"], 2500);

    const history = asR(await getMarketHistory(db, { marketId }));
    assert.equal(history["status"], "ok");
    assert.equal(asArr(history["points"]).length, 3);

    const volume = asR(await getMarketVolume(db, { marketId }, NOW));
    assert.equal(volume["status"], "ok");
    assert.equal(volume["trades"], 3);

    // Every category of the composed answer is present and grounded.
    for (const [category, result] of [
      ["game", game],
      ["liveState", live],
      ["recentForm", recent],
      ["headToHead", h2h],
      ["price", price],
      ["liquidity", liquidity],
      ["history", history],
      ["volume", volume],
    ] as const) {
      assert.equal(asR(result)["status"], "ok", `category ${category} must resolve`);
    }
  });
});

// ─── 030 rule — the whole suite is read-only, no audit rows ─────────────────

void describe("039 tools are read-only under the 030 audit rule", () => {
  void it("auditActionForToolCall maps every sports-data tool to null (no audit row)", async () => {
    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
    process.env.PRIVY_APP_ID ??= "test-stub";
    process.env.PRIVY_APP_SECRET ??= "test-stub";
    const { auditActionForToolCall } = await import("../agent-chat.ts");
    for (const tool of [
      "get_game",
      "get_live_game_state",
      "get_team_stats",
      "get_player_stats",
      "get_player_injury_status",
      "get_recent_games",
      "get_head_to_head",
      "get_standings",
      "get_play_by_play",
      "get_market_price",
      "get_market_history",
      "get_market_volume",
      "get_market_liquidity",
    ]) {
      assert.equal(auditActionForToolCall(tool, {}), null, tool);
    }
  });
});

void describe("task 056 — mantua_get_market (getMarketOverview)", () => {
  void it("composes game, markets, latest price, depth and 24h volume by providerEventId", async () => {
    const res = asR(await getMarketOverview(db, { providerEventId: "pe-e-live" }, NOW));
    assert.equal(res["status"], "ok");
    assert.equal(asR(res["game"])["providerEventId"], "pe-e-live");
    const ms = asArr(res["markets"]);
    assert.equal(ms.length, 2);
    const m0 = ms.find((m) => m["outcomeIndex"] === 0);
    assert.ok(m0);
    assert.equal(asR(m0["price"])["impliedProbabilityBps"], 6600);
    assert.equal(asR(m0["price"])["ageSeconds"], 1800);
    assert.equal(m0["liquidityUsdc"], 2500);
    // three fills inside 24h: 100 + 50 + 30 USDC; the 48h-old one is out.
    assert.equal(m0["volume24hUsdc"], 180);
    assert.equal(m0["trades24h"], 3);
    const m1 = ms.find((m) => m["outcomeIndex"] === 1);
    assert.ok(m1);
    assert.equal(m1["price"], null);
    assert.equal(m1["liquidityUsdc"], null);
    assert.equal(m1["poolDeployed"], false);
  });

  void it("resolves by marketId, and reports not_found honestly", async () => {
    const res = asR(await getMarketOverview(db, { marketId: M0 }, NOW));
    assert.equal(res["status"], "ok");
    assert.equal(asR(res["game"])["providerEventId"], "pe-e-live");
    const missing = asR(await getMarketOverview(db, { providerEventId: "999" }, NOW));
    assert.equal(missing["status"], "not_found");
    await assert.rejects(getMarketOverview(db, {}, NOW), /providerEventId or marketId/);
  });
});

void describe("task 059 — mantua_analyze_market (sports_intelligence)", () => {
  void it("composes the analysis for 'Falcons' from the canonical fixture and hands back the simulate arguments", async () => {
    const res = asR(await analyzeMarket(db, { team: "Falcons" }, NOW));
    assert.equal(res["status"], "ok");
    assert.equal(res["skill"], "sports_intelligence");
    assert.equal(res["side"], "home");
    assert.equal(res["team"], "Atlanta Falcons");
    assert.equal(res["opponent"], "New Orleans Saints");
    const market = asR(res["market"]);
    assert.equal(market["marketId"], M0);
    assert.equal(market["impliedProbabilityBps"], 6600);
    assert.equal(market["liquidityUsdc"], 2500);
    const analysis = asR(res["analysis"]);
    const p = Number(analysis["probabilityBps"]);
    assert.ok(p >= 500 && p <= 9500);
    const factors = asArr(analysis["evidence"]).map((e) => e["factor"]);
    assert.ok(factors.includes("venue"));
    assert.ok(factors.includes("recent form"));
    assert.ok(factors.includes("injuries"), "the open WR injury is evidence");
    assert.ok(factors.includes("live score"), "the game is in progress");
    assert.ok(
      (analysis["riskFactors"] as unknown[]).some(
        (r) => typeof r === "string" && /in-play/.test(r),
      ),
    );
    const inputs = asR(res["inputs"]);
    assert.deepEqual(asR(inputs["team"])["recentForm"], ["W", "L", "W", "W"]);
    assert.equal(asR(inputs["headToHead"])["teamWins"], 1);
    assert.equal(asR(inputs["headToHead"])["opponentWins"], 1);
    const next = res["next"];
    if (next !== null) {
      assert.equal(asR(next)["tool"], "mantua_simulate_trade");
    }
  });

  void it("resolves by providerEventId + outcomeIndex and reports not_found honestly", async () => {
    const away = asR(
      await analyzeMarket(db, { providerEventId: "pe-e-live", outcomeIndex: 1 }, NOW),
    );
    assert.equal(away["status"], "ok");
    assert.equal(away["side"], "away");
    assert.equal(away["team"], "New Orleans Saints");
    const missing = asR(await analyzeMarket(db, { providerEventId: "nope" }, NOW));
    assert.equal(missing["status"], "not_found");
    await assert.rejects(analyzeMarket(db, {}, NOW), /team, providerEventId or marketId/);
  });
});

void describe("task 010 — the analysis serves what the NFL win-probability slot serves", () => {
  void it("while the estimator is production the analysis is the estimator's, and says so", async () => {
    const res = asR(await analyzeMarket(db, { team: "Falcons" }, NOW));
    const production = asR(res["production"]);
    assert.equal(production["source"], "model");
    assert.equal(production["model"], "v_fix_structural");
    assert.ok(asArr(asR(res["analysis"])["evidence"]).length > 0);
  });

  void it("on the kill switch the market consensus is served, stated, with none of the estimator's output", async () => {
    const killed = { ...db, productionSlot: () => Promise.resolve("market consensus" as const) };
    const res = asR(await analyzeMarket(killed, { team: "Falcons" }, NOW));
    assert.equal(res["status"], "ok");
    const production = asR(res["production"]);
    assert.equal(production["source"], "market consensus");
    assert.match(String(production["statement"]), /market consensus/);
    const analysis = asR(res["analysis"]);
    assert.deepEqual(asArr(analysis["evidence"]), []);
    assert.equal(asR(analysis["suggestedAction"])["kind"], "hold");
    assert.equal(asR(res["edge"])["status"], "none", "no Mantua estimate, so no edge");
    assert.notEqual(Number(analysis["probabilityBps"]), 0);
  });

  void it("the quarterbacks, the history and the recorded line ride with the brief, and a failed read fails nothing", async () => {
    const asked: string[] = [];
    const withLine = {
      ...db,
      listLineObservations: () =>
        Promise.resolve([
          {
            observedAt: new Date(NOW.getTime() - 3 * 86_400_000),
            homeImpliedBps: 5500,
            sportsbook: "DraftKings",
            rawHomeOdds: "-125",
            rawAwayOdds: "105",
            spread: "-1.5",
          },
          {
            observedAt: new Date(NOW.getTime() - 3_600_000),
            homeImpliedBps: 5800,
            sportsbook: "DraftKings",
            rawHomeOdds: "-140",
            rawAwayOdds: "118",
            spread: "-2.5",
          },
        ]),
    };
    const res = asR(
      await analyzeMarket(withLine, { team: "Falcons" }, NOW, undefined, {
        depthChart: (code) => {
          asked.push(code);
          return Promise.resolve([`${code} Starter`, `${code} Backup`]);
        },
        // A named quarterback is shown only when he is on the team's roster.
        roster: (code) => Promise.resolve([`${code} Starter`, `${code} Backup`, "Dee Catchman"]),
      }),
    );
    assert.equal(res["status"], "ok");
    const factors = asR(asR(res["brief"])["keyFactors"]);
    assert.equal(asked.length, 2);
    assert.equal(asR(factors["quarterbacks"])["state"], "confirmed");
    for (const code of asked) {
      assert.match(
        String(asR(factors["quarterbacks"])["text"]),
        new RegExp(`${code} Starter starts`),
      );
    }
    assert.equal(asR(factors["headToHead"])["state"], "confirmed");
    assert.match(String(asR(factors["headToHead"])["text"]), /^Since 1999, playoffs included: /);
    assert.equal(asR(factors["marketMovement"])["state"], "confirmed");
    assert.match(String(asR(factors["marketMovement"])["text"]), /across 2 recorded lines/);
    assert.equal(asR(factors["marketReaction"])["state"], "confirmed");

    const failed = asR(
      await analyzeMarket(
        { ...db, listLineObservations: () => Promise.reject(new Error("down")) },
        { team: "Falcons" },
        NOW,
        undefined,
        { depthChart: () => Promise.reject(new Error("down")) },
      ),
    );
    assert.equal(failed["status"], "ok");
    const bare = asR(asR(failed["brief"])["keyFactors"]);
    assert.equal(asR(bare["marketReaction"])["state"], "unverified");
    assert.equal(asR(bare["headToHead"])["state"], "confirmed");
  });

  void it("the weather read rides with the analysis and the brief, and a failed read fails nothing", async () => {
    const seen: unknown[] = [];
    const block = {
      status: "forecast" as const,
      roof: "outdoor" as const,
      venue: null,
      text: "Outdoors. Snow, 28°F at kickoff.",
      forecast: null,
      flags: ["snow likely"],
      material: true,
      source: "US National Weather Service",
      note: "Context only.",
    };
    const res = asR(
      await analyzeMarket(db, { team: "Falcons" }, NOW, undefined, {
        weather: (game) => {
          seen.push(game);
          return Promise.resolve(block);
        },
      }),
    );
    assert.deepEqual(res["weather"], block);
    assert.equal(asR(seen[0])["league"], "nfl");
    assert.deepEqual(asR(asR(asR(res["brief"])["keyFactors"])["weather"]), {
      text: block.text,
      state: "confirmed",
    });
    const failed = asR(
      await analyzeMarket(db, { team: "Falcons" }, NOW, undefined, {
        weather: () => Promise.reject(new Error("down")),
      }),
    );
    assert.equal(failed["status"], "ok");
    assert.equal("weather" in failed, false);
    assert.equal("weather" in asR(await analyzeMarket(db, { team: "Falcons" }, NOW)), false);
  });

  void it("Task 115 — the season read becomes the brief's season factor; a failed read is not read", async () => {
    const asked: number[] = [];
    const rows = { events: [], lines: {}, scoringPlays: {}, standings: [], ledger: [] };
    const res = asR(
      await analyzeMarket(db, { team: "Falcons" }, NOW, undefined, {
        season: (season) => {
          asked.push(season);
          return Promise.resolve(rows);
        },
      }),
    );
    assert.deepEqual(asked, [2026]);
    const factor = asR(asR(asR(res["brief"])["keyFactors"])["season"]);
    assert.equal(factor["state"], "confirmed");
    assert.match(String(factor["text"]), /no finished games of this season are stored/);
    const failed = asR(
      await analyzeMarket(db, { team: "Falcons" }, NOW, undefined, {
        season: () => Promise.reject(new Error("db down")),
      }),
    );
    assert.equal(failed["status"], "ok");
    assert.equal(asR(asR(asR(failed["brief"])["keyFactors"])["season"])["state"], "unverified");
    const none = asR(await analyzeMarket(db, { team: "Falcons" }, NOW));
    assert.equal("season" in asR(asR(none["brief"])["keyFactors"]), false);
  });

  void it("a store-served production model is shown from its stored forecast before kickoff, and the market consensus otherwise", async () => {
    const ref = { model: "v_adjustments", version: "task-004+0f45c5191a20" };
    const asked: string[] = [];
    const stored = (id: string) => ({
      model: ref.model,
      modelVersion: ref.version,
      gameId: "2026_02_ATL_NO",
      providerEventId: id,
      decision: "report" as const,
      pHomeWin: 0.71,
      kickoffMs: days(7).getTime(),
      computedMs: NOW.getTime() - 3_600_000,
    });
    const promoted = {
      ...db,
      productionSlot: () => Promise.resolve(ref),
      servingForecast: (_: unknown, id: string) => {
        asked.push(id);
        return Promise.resolve(id === "pe-e-sched" ? stored(id) : null);
      },
    };
    const seen: unknown[] = [];
    const sink = { observe: (out: unknown) => void seen.push(out) };
    const home = asR(
      await analyzeMarket(promoted, { providerEventId: "pe-e-sched", outcomeIndex: 0 }, NOW, sink),
    );
    assert.equal(home["status"], "ok");
    assert.deepEqual(
      [asR(home["production"])["source"], asR(home["production"])["model"]],
      ["model", "v_adjustments"],
    );
    assert.equal(asR(home["production"])["version"], ref.version);
    const analysis = asR(home["analysis"]);
    assert.equal(analysis["probabilityBps"], 7100);
    assert.deepEqual(asArr(analysis["evidence"]), [], "none of the estimator's arithmetic");
    assert.equal(asR(analysis["suggestedAction"])["kind"], "hold");
    assert.notEqual(asR(home["edge"])["status"], "qualified");
    assert.equal(
      seen.length,
      0,
      "scored in the live store, not filed under the estimator's version",
    );
    const away = asR(
      await analyzeMarket(promoted, { providerEventId: "pe-e-sched", outcomeIndex: 1 }, NOW),
    );
    assert.equal(asR(away["analysis"])["probabilityBps"], 2900);

    // A game in progress: the model forecasts only before kickoff.
    const live = asR(await analyzeMarket(promoted, { team: "Falcons" }, NOW));
    if (live["status"] === "ok") {
      assert.equal(asR(live["production"])["source"], "market consensus");
      assert.match(String(asR(live["production"])["statement"]), /only before kickoff/);
    } else {
      assert.match(String(live["reason"]), /only before kickoff/);
    }

    // A failed read never shows the estimator's number in the model's place.
    const down = asR(
      await analyzeMarket(
        { ...promoted, servingForecast: () => Promise.reject(new Error("down")) },
        { providerEventId: "pe-e-sched", outcomeIndex: 0 },
        NOW,
      ),
    );
    if (down["status"] === "ok")
      assert.equal(asR(down["production"])["source"], "market consensus");
    else assert.match(String(down["reason"]), /no forecast for this game yet/);

    // While the estimator is production the stored forecasts are never read.
    asked.length = 0;
    await analyzeMarket(
      { ...db, servingForecast: promoted.servingForecast },
      { providerEventId: "pe-e-sched", outcomeIndex: 0 },
      NOW,
    );
    assert.deepEqual(asked, []);
  });

  void it("with the Mantua score on, the analysis shows the score model and its edge even under the kill switch", async () => {
    const ref = { model: "v_adjustments", version: "task-004+0f45c5191a20" };
    const scored = {
      ...db,
      productionSlot: () => Promise.resolve("market consensus" as const),
      scoreModel: () => Promise.resolve(ref),
      servingForecast: (_: unknown, id: string) =>
        Promise.resolve(
          id === "pe-e-sched"
            ? {
                model: ref.model,
                modelVersion: ref.version,
                gameId: "2026_02_ATL_NO",
                providerEventId: id,
                decision: "report" as const,
                pHomeWin: 0.71,
                kickoffMs: days(7).getTime(),
                computedMs: NOW.getTime() - 3_600_000,
              }
            : null,
        ),
    };
    const seen: unknown[] = [];
    const sink = { observe: (out: unknown) => void seen.push(out) };
    const home = asR(
      await analyzeMarket(scored, { providerEventId: "pe-e-sched", outcomeIndex: 0 }, NOW, sink),
    );
    assert.equal(home["status"], "ok");
    assert.equal(asR(home["production"])["source"], "model");
    assert.doesNotMatch(String(asR(home["production"])["statement"]), /production model/);
    const score = asR(home["score"]);
    assert.equal(score["status"], "ok");
    assert.equal(score["model"], "v_adjustments");
    assert.equal(score["probabilityBps"], 7100);
    const market = score["marketBps"];
    if (typeof market === "number") {
      assert.equal(score["edgeBps"], 7100 - market);
      assert.equal(score["edgePoints"], Math.round((7100 - market) / 10) / 10);
    } else {
      assert.equal(score["edgeBps"], null);
    }
    const snapshot = asR(asR(home["brief"])["snapshot"]);
    assert.equal(snapshot["gapName"], "edge");
    // Display only: never a qualified signal, never a ledger row.
    assert.equal(asR(asR(home["analysis"])["suggestedAction"])["kind"], "hold");
    assert.notEqual(asR(home["edge"])["status"], "qualified");
    assert.equal(seen.length, 0);
    // The other side is the complement, so the two edges mirror each other.
    const away = asR(
      await analyzeMarket(scored, { providerEventId: "pe-e-sched", outcomeIndex: 1 }, NOW),
    );
    assert.equal(asR(away["score"])["probabilityBps"], 2900);

    // No forecast for a game: the market consensus, and the score says why.
    const none = asR(
      await analyzeMarket(
        { ...scored, servingForecast: () => Promise.resolve(null) },
        { providerEventId: "pe-e-sched", outcomeIndex: 0 },
        NOW,
      ),
    );
    if (none["status"] === "ok") {
      assert.equal(asR(none["score"])["status"], "unavailable");
      assert.match(String(asR(none["score"])["reason"]), /no forecast for this game yet/);
      assert.equal(asR(asR(none["brief"])["snapshot"])["gapName"], "gap");
    }

    // Switch off (no score model): the slot's answer, and no score block.
    const off = asR(
      await analyzeMarket(
        { ...scored, scoreModel: () => Promise.resolve(null) },
        { providerEventId: "pe-e-sched", outcomeIndex: 0 },
        NOW,
      ),
    );
    if (off["status"] === "ok") {
      assert.equal(asR(off["production"])["source"], "market consensus");
      assert.equal(off["score"], undefined);
    }
  });

  void it("on the market consensus the brief has no model gap, the ledger gets no row, and the evaluation checkpoint still reads the estimator", async () => {
    const killed = { ...db, productionSlot: () => Promise.resolve("market consensus" as const) };
    const seen: unknown[] = [];
    const sink = { observe: (out: unknown) => void seen.push(out) };
    const res = asR(await analyzeMarket(killed, { team: "Falcons" }, NOW, sink));
    assert.equal(seen.length, 0, "no model forecast was formed, so none is recorded");
    const brief = asR(res["brief"]);
    const decision = asR(brief["decision"]);
    assert.equal(asR(brief["snapshot"])["gapPoints"], null);
    assert.match(String(asR(brief["snapshot"])["mantuaProbability"]), /\(the market consensus\)$/);
    assert.equal(decision["paperTrade"], null);
    assert.notEqual(decision["assessment"], "Paper trade");
    assert.equal(
      asR(brief["confidence"])["forecastCalibration"],
      "not applicable (market consensus)",
    );
    // While the estimator is production the same call is recorded.
    await analyzeMarket(db, { team: "Falcons" }, NOW, sink);
    assert.equal(seen.length, 1);
    // The scheduled checkpoint scores the estimator whatever the slot serves.
    const evaluated = asR(
      await analyzeMarket(killed, { team: "Falcons" }, NOW, undefined, {
        evaluateEstimator: true,
      }),
    );
    assert.equal(asR(evaluated["production"])["source"], "model");
    assert.ok(asArr(asR(evaluated["analysis"])["evidence"]).length > 0);
  });

  void it("a model with no serving implementation registered as production is never served: market consensus instead", async () => {
    const shadow = {
      ...db,
      productionSlot: () => Promise.resolve({ model: "margin-rating", version: "x" }),
    };
    const res = asR(await analyzeMarket(shadow, { team: "Falcons" }, NOW));
    assert.equal(asR(res["production"])["source"], "market consensus");
    assert.match(String(asR(res["production"])["statement"]), /no serving implementation/);
  });
});
