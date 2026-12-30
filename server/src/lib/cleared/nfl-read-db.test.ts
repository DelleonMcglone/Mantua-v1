/**
 * The cleared NFL reads on a real Postgres (only when VENUE_TEST_DATABASE_URL
 * is set). The rows of other sources in the same tables hold a planted value:
 * it must never be in a result.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { inArray } from "drizzle-orm";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { teamGameStats } from "../../db/schema/historical.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { consensusProbabilities } from "../../db/schema/odds-snapshots.ts";
import type { VenueGame } from "../sports/prediction-markets.ts";
import { nflResearch, nflTable, nflWeek } from "./nfl-read.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const PLANTED = 77;
const SEASON = 2091;
const DAY = 86_400_000;
const NOW = Date.parse("2091-09-20T12:00:00Z");
const ids = ["2091_01_CHI_GB", "2091_02_DET_CHI", "2091_03_CHI_MIN", "2091_03_DAL_NYG"];
const game = (id: string, days: number, score?: [number, number]) => {
  const [, week, away, home] = id.split("_");
  return {
    gameId: id,
    season: SEASON,
    week: Number(week),
    seasonType: "REG",
    homeTeamKey: `nfl:${home}`,
    awayTeamKey: `nfl:${away}`,
    kickoffAt: new Date(NOW + days * DAY),
    espnEventId: "ESPN-PLANTED",
    ...(score ? { homeScore: score[0], awayScore: score[1] } : {}),
  };
};
const line = (hours: number, homeProb: string, over: Record<string, unknown> = {}) => ({
  canonicalGameId: "2091_03_CHI_MIN",
  asOf: new Date(NOW - hours * 3_600_000),
  kickoffAt: new Date(NOW + 2 * DAY),
  provider: "the-odds-api",
  aggregateMethod: "median",
  noVigMethod: "proportional",
  homeProb,
  awayProb: String(1 - Number(homeProb)),
  bookCount: 11,
  books: [],
  ...over,
});
const stat = (id: string, team: string, score: number, sourceId = "nflverse") => ({
  sourceId,
  leagueSlug: "nfl",
  season: SEASON,
  seasonType: "regular",
  providerGameId: id,
  providerTeamId: team,
  providerOpponentId: "x",
  teamAbbreviation: team,
  isHome: true,
  teamScore: score,
  opponentScore: 0,
  stats: { passing_yards: score * 10 },
  contentHash: "h",
  gameStartsAt: new Date(NOW),
  availableAt: new Date(NOW),
});
const venue: VenueGame = {
  venue: "polymarket",
  id: "p",
  title: "Bears at Vikings",
  url: "https://polymarket.com/x",
  gameStartUtc: new Date(NOW + 2 * DAY).toISOString(),
  gameDateEastern: null,
  awayLabel: "Bears",
  homeLabel: "Vikings",
  homeBps: 5510,
  awayBps: 4490,
} as VenueGame;
const deps = {
  polymarket: () => Promise.resolve([venue]),
  weather: () => Promise.reject(new Error("down")),
};

void describe(
  "the cleared NFL reads on stored data",
  {
    skip: !url && "VENUE_TEST_DATABASE_URL not set",
  },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    const wipe = async () => {
      await db.delete(canonicalGames).where(inArray(canonicalGames.gameId, ids));
      await db
        .delete(consensusProbabilities)
        .where(inArray(consensusProbabilities.canonicalGameId, ids));
      await db.delete(teamGameStats).where(inArray(teamGameStats.providerGameId, ids));
    };
    before(async () => {
      await wipe();
      await db
        .insert(canonicalGames)
        .values([
          game("2091_01_CHI_GB", -14, [17, 24]),
          game("2091_02_DET_CHI", -7, [20, 27]),
          game("2091_03_CHI_MIN", 2),
          game("2091_03_DAL_NYG", 2),
        ]);
      await db.insert(consensusProbabilities).values([
        line(48, "0.58"),
        line(1, "0.561"),
        line(0.5, "0.77", { provider: "other" }),
        line(0.4, "0.77", { aggregateMethod: "mean" }),
        // Taken after kickoff: not a line before the game.
        line(-72, "0.77"),
      ]);
      await db
        .insert(teamGameStats)
        .values([
          stat("2091_01_CHI_GB", "CHI", 24),
          stat("2091_01_CHI_GB", "GB", 17),
          stat("2091_02_DET_CHI", "CHI", 20),
          stat("2091_02_DET_CHI", "DET", 27),
          stat("2091_02_DET_CHI", "CHI", PLANTED, "espn-site-api"),
        ]);
    });
    after(async () => {
      await wipe();
      await pool.end();
    });

    void it("research: the record, form, averages, the line and its movement, and Polymarket", async () => {
      const r = await nflResearch(db, { team: "Bears" }, NOW, deps);
      assert.ok(r.status === "ok");
      assert.equal(r.team.team, "Chicago Bears");
      assert.equal(r.team.record, "1-1");
      assert.equal(r.team.pointDifferential, 0);
      assert.deepEqual(
        r.team.lastGames.map((g) => g.result),
        ["lost 20-27", "won 24-17"],
      );
      assert.equal(r.team.averages?.offense["points a game"], 22);
      assert.equal(r.team.averages.offense["passing yards a game"], 220);
      assert.equal(r.team.averages.allowed?.["points a game"], 22);
      assert.equal(r.opponent?.team, "Minnesota Vikings");
      const next = r.nextGame;
      assert.deepEqual(next?.sportsbookConsensus?.winPercent, {
        "Minnesota Vikings": "56.1%",
        "Chicago Bears": "43.9%",
      });
      assert.equal(
        next.sportsbookConsensus.movement,
        "moved 1.9 points toward the Chicago Bears since it was first recorded",
      );
      assert.deepEqual(next.polymarket?.winPercent, {
        "Minnesota Vikings": "55.1%",
        "Chicago Bears": "44.9%",
      });
      assert.equal(r.weather, null, "a weather service that is down does not stop the read");
      assert.doesNotMatch(JSON.stringify(r), /ESPN|77/);
    });

    void it("a matchup that is over, a team it cannot tell, and the same team twice", async () => {
      const over = await nflResearch(db, { team: "Bears", opponent: "Packers" }, NOW, deps);
      assert.ok(over.status === "ok" && over.nextGame === null && over.matchup !== undefined);
      for (const input of [
        { team: "Lakers" },
        { team: "New York" },
        { team: "Bears", opponent: "Chicago Bears" },
      ])
        assert.equal((await nflResearch(db, input, NOW, deps)).status, "not_found");
    });

    void it("the week: this week by default, a past week with its results, none for an empty one", async () => {
      const w = await nflWeek(db, {}, NOW, deps);
      assert.ok(w.status === "ok");
      assert.equal(w.week, 3);
      assert.equal(w.games.length, 2);
      assert.ok(
        w.games.some((g) => g.sportsbookConsensus === null),
        "no line is no figure",
      );
      const past = await nflWeek(db, { week: 1 }, NOW, deps);
      assert.ok(past.status === "ok");
      assert.match(JSON.stringify(past.games[0]), /Green Bay Packers 17, Chicago Bears 24/);
      assert.equal((await nflWeek(db, { week: 9 }, NOW, deps)).status, "not_found");
      const down = await nflWeek(db, {}, NOW, { polymarket: () => Promise.reject(new Error("x")) });
      assert.ok(down.status === "ok" && down.polymarket !== undefined);
    });

    void it("the table holds all 32 teams, with their records", async () => {
      const t = await nflTable(db, NOW);
      assert.ok(t.status === "ok");
      assert.equal(t.teams.length, 32);
      assert.equal(t.teams.find((x) => x.team === "Detroit Lions")?.record, "1-0");
    });
  },
);
