import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import type { DB } from "../../db/client.ts";
import { KICK, setup } from "./feed-fake.ts";
import { getMarket } from "./read.ts";
import { getExecutablePrice } from "./read-executable.ts";
import { pgSink } from "./store.ts";
import { buildCoverage } from "./coverage-read.ts";
import { getCrossVenue } from "./read-cross-venue.ts";
import { reviewQueueByTemplate } from "./review-read.ts";

/**
 * Integration test against a real Postgres with migrations 0039, 0040 and 0042:
 * runs only when VENUE_TEST_DATABASE_URL is set. Writes through the feed
 * and the Postgres sink, then proves the SQL reads see nothing received
 * after `as_of`.
 */
const url = process.env["VENUE_TEST_DATABASE_URL"];

void describe(
  "venue data store + reads against Postgres (Task 012)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const T0 = KICK - 3_600_000;
    let ids: string[] = [];

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(
        sql`TRUNCATE venue_contracts, venue_contract_status, venue_contract_mappings, venue_market_stats, venue_book_snapshots, venue_top_of_book, venue_trades, venue_feed_heartbeats, venue_feed_incidents`,
      );
      // The test owns the schedule rows for its pair: a second MIA at BUF game would make the match ambiguous.
      await db.execute(
        sql`DELETE FROM canonical_games WHERE home_team_key = 'nfl:BUF' AND away_team_key = 'nfl:MIA'`,
      );
      await db.insert(canonicalGames).values({
        gameId: "2026_12_MIA_BUF",
        season: 2026,
        week: 12,
        seasonType: "REG",
        homeTeamKey: "nfl:BUF",
        awayTeamKey: "nfl:MIA",
        kickoffAt: new Date(KICK),
        neutralSite: false,
      });
      const live = setup(T0, pgSink(db));
      await live.feed.discover({ from: KICK - 1, to: KICK + 1 });
      ids = live.ids;
      live.setBooks({ [ids[0]]: { bid: "0.40", ask: "0.42", hash: "a" } });
      await live.feed.refresh([ids[0]]);
      await live.feed.heartbeat();
      live.tick(600_000);
      live.setBooks({ [ids[0]]: { bid: "0.10", ask: "0.90", hash: "b" } });
      await live.feed.refresh([ids[0]]);
      await live.feed.heartbeat();
      await live.feed.flush();
    });
    after(async () => {
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("get_market lists the game's six contracts with the top as of the first refresh", async () => {
      const m = await getMarket(db, "2026_12_MIA_BUF", T0 + 1_000);
      assert.equal(m.contracts.length, 6);
      const c = m.contracts.find((x) => x.contract.contractId === ids[0]);
      assert.ok(c);
      assert.equal(c.top?.bestBid, 0.4);
      assert.equal(c.mapping.status, "review");
    });
    void it("no look-ahead: the later book is invisible before it was received", async () => {
      const early = await getExecutablePrice(db, ids[0], "buy", 5, T0 + 599_999);
      const late = await getExecutablePrice(db, ids[0], "buy", 5, T0 + 600_000);
      assert.equal(early?.lastKnown?.averagePrice, 0.42);
      assert.equal(late?.result?.averagePrice, 0.9);
    });
    void it("ten minutes without a heartbeat: the earlier price is stale, not current", async () => {
      const early = await getExecutablePrice(db, ids[0], "buy", 5, T0 + 599_999);
      assert.ok(early);
      assert.equal(early.result, null);
      assert.deepEqual(early.staleReasons, ["feed_not_confirmed"]);
    });
    void it("before discovery the game has no venue contracts at all", async () => {
      const m = await getMarket(db, "2026_12_MIA_BUF", T0 - 1);
      assert.equal(m.contracts.length, 0);
    });
    void it("after the feed stops confirming, the price is stale, not current", async () => {
      const m = await getMarket(db, "2026_12_MIA_BUF", T0 + 600_000 + 120_001);
      const c = m.contracts.find((x) => x.contract.contractId === ids[0]);
      assert.ok(c);
      assert.equal(c.stale, true);
      assert.equal(c.top, null);
      assert.equal(c.lastKnownTop?.bestBid, 0.1);
    });
    void it("the review queue groups the six contracts by wording template, with raw text", async () => {
      const q = await reviewQueueByTemplate(db, "polymarket");
      assert.equal(
        q.reduce((a, g) => a + g.contracts, 0),
        6,
      );
      assert.deepEqual(
        new Set(q.map((g) => g.marketKind)),
        new Set(["moneyline", "spread", "total"]),
      );
      assert.ok(q.every((g) => g.reasons.includes("non_plain_template_not_approved")));
      assert.match(q[0]?.example ?? "", /In the upcoming NFL football game/);
    });
    void it("the coverage report counts the game as queued only, with feed minutes", async () => {
      const day = Date.UTC(2026, 10, 22);
      const r = await buildCoverage(db, "polymarket", day);
      const v = r.venues[0];
      assert.ok(v);
      assert.deepEqual([v.mappedGames, v.queuedOnlyGames, v.runningMinutes], [0, 1, 2]);
      assert.equal(v.avgDepth2cUsd, 4.1); // (8.20 + 0) / 2: the 0.10/0.90 book has nothing within 2¢
    });
    void it("the cross-venue view shows the venue price labelled as awaiting review, no gap", async () => {
      const v = await getCrossVenue(db, "2026_12_MIA_BUF", T0 + 1_000);
      assert.ok(v);
      assert.equal(v.inPlay, false);
      assert.equal(v.venues[0]?.mappingStatus, "review");
      assert.equal(v.venues[0]?.gapVsConsensusPts, null);
      assert.equal(v.synthesis, null);
      assert.match(v.synthesisNote ?? "", /shadow store/);
      const withSynth = await getCrossVenue(db, "2026_12_MIA_BUF", T0 + 1_000, () =>
        Promise.resolve({ pHome: 0.9, recordedAt: T0, decision: "inactives", version: "v" }),
      );
      assert.equal(withSynth?.synthesis?.pHome, 0.9);
      assert.equal(await getCrossVenue(db, "no_such_game", T0), null);
    });
  },
);
