import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { consensusProbabilities } from "../../db/schema/odds-snapshots.ts";
import { OWNER_SPEC_CONFIRMATIONS } from "../contract-spec/confirmations.ts";
import { input } from "../contract-spec/extract-fake.ts";
import { extractPolymarketSpec } from "../contract-spec/polymarket-extract.ts";
import { saveSpecVersion } from "../contract-spec/store.ts";
import { KICK, setup } from "../venue-data/feed-fake.ts";
import { pgSink } from "../venue-data/store.ts";
import { estimateCostsAt } from "../costs/estimate-read.ts";
import { costModelFromDb } from "../costs/store.ts";
import { liquidityProfile } from "../liquidity/liquidity-profile.ts";
import { liquiditySlate } from "../liquidity/slate.ts";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { readSettings } from "../sizing/settings.ts";
import { sizePosition, sizeSlateAt } from "../sizing/size-read.ts";
import { labelChanges } from "../uncertainty/label-change.ts";
import { expectedValue } from "./expected-value.ts";

/**
 * Integration test against a real Postgres with migrations 0039, 0040,
 * 0042 and 0043: runs only when VENUE_TEST_DATABASE_URL is set. Holds the
 * shared advisory lock so the other database tests never interleave.
 */
const url = process.env["VENUE_TEST_DATABASE_URL"];
const T0 = KICK - 3 * 3_600_000;

void describe(
  "expected_value against Postgres (Task 014)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    let ids: string[] = [];
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(
        sql`TRUNCATE venue_contracts, venue_contract_status, venue_contract_mappings, venue_book_snapshots, venue_top_of_book, venue_feed_heartbeats, contract_spec_versions`,
      );
      await db.execute(
        sql`DELETE FROM canonical_games WHERE home_team_key = 'nfl:BUF' AND away_team_key = 'nfl:MIA'`,
      );
      await db.execute(
        sql`DELETE FROM consensus_probabilities WHERE canonical_game_id = '2026_12_MIA_BUF'`,
      );
      await db.insert(schema.canonicalGames).values({
        gameId: "2026_12_MIA_BUF",
        season: 2026,
        week: 12,
        seasonType: "REG",
        homeTeamKey: "nfl:BUF",
        awayTeamKey: "nfl:MIA",
        kickoffAt: new Date(KICK),
        neutralSite: false,
      });
      const cons = (asOf: number, home: string) => ({
        canonicalGameId: "2026_12_MIA_BUF",
        asOf: new Date(asOf),
        kickoffAt: new Date(KICK),
        provider: "the-odds-api",
        aggregateMethod: "median",
        noVigMethod: "proportional",
        homeProb: home,
        awayProb: String(1 - Number(home)),
        bookCount: 9,
        books: [],
      });
      await db
        .insert(consensusProbabilities)
        .values([cons(T0 - 60_000, "0.6"), cons(T0 + 60_000, "0.9")]);
      const live = setup(T0, pgSink(db));
      await live.feed.discover({ from: KICK - 1, to: KICK + 1 });
      ids = live.ids;
      live.setBooks({
        [ids[0]]: { bid: "0.40", ask: "0.42", hash: "a" },
        [ids[1]]: { bid: "0.55", ask: "0.58", hash: "b" },
      });
      await live.feed.refresh([ids[0], ids[1]]);
      await live.feed.heartbeat();
      await live.feed.flush();
      for (const [kind, label, id] of [
        ["moneyline", "Dolphins", ids[0]],
        ["moneyline", "Bills", ids[1]],
      ] as const) {
        const spec = extractPolymarketSpec(
          input(kind, label, { confirmations: OWNER_SPEC_CONFIRMATIONS }),
        );
        await saveSpecVersion(db, "polymarket", {
          contractId: id,
          version: 1,
          validFrom: T0 - 120_000,
          rawHash: "h",
          spec,
          complete: true,
          missing: [],
          diff: null,
          reviewStatus: "initial",
        });
      }
    });
    after(async () => {
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });
    void it("YES on Dolphins at the stored ask, priced on the consensus as of then (0.6, not the later 0.9)", async () => {
      const r = await expectedValue(db, ids[0], "yes", 1, T0 + 1_000);
      assert.ok(r?.evaluable);
      assert.deepEqual(
        [r.payout.probability, r.price.averagePrice, r.ev.perContract, r.label],
        [0.4003, 0.42, -0.0197, "no approved signal"],
      );
    });
    void it("NO on Dolphins buys the Bills token at its own ask", async () => {
      const r = await expectedValue(db, ids[0], "no", 1, T0 + 1_000);
      assert.ok(r?.evaluable);
      assert.deepEqual([r.payout.probability, r.price.averagePrice], [0.5997, 0.58]);
    });
    void it("before the book existed, or once the feed stopped confirming: not evaluable", async () => {
      const early = await expectedValue(db, ids[0], "yes", 1, T0 - 1);
      const late = await expectedValue(db, ids[0], "yes", 1, T0 + 10 * 60_000);
      assert.equal(early?.evaluable ? null : early?.reason, "no order book at as_of");
      assert.equal(late?.evaluable ? null : late?.reason, "stale order book: feed_not_confirmed");
    });
    void it("the label-change report covers the slate and says why a contract was not evaluated", async () => {
      // the slate takes mapped contracts only; the fixture's mappings await review, and the report says so
      const queued = await labelChanges(db, T0 + 1_000, 1);
      assert.deepEqual([queued.contracts, queued.awaitingReview, queued.evaluated], [0, 2, 0]);
      await db.execute(sql`UPDATE venue_contract_mappings SET status = 'mapped'`);
      const fresh = await labelChanges(db, T0 + 1_000, 1);
      assert.ok(fresh.games >= 1);
      assert.deepEqual([fresh.contracts, fresh.evaluated, fresh.notEvaluable], [2, 2, []]);
      const stale = await labelChanges(db, T0 + 10 * 60_000, 1);
      assert.deepEqual(
        [stale.contracts, stale.evaluated, stale.notEvaluable],
        [2, 0, [{ reason: "stale order book: feed_not_confirmed", n: 2 }]],
      );
    });
    void it("estimate_costs and net EV from stored data: 1 contract at the 0.42 ask pays a 0.01218 fee", async () => {
      const c = await estimateCostsAt(db, ids[0], "yes", 1, T0 + 1_000);
      assert.ok(c.available);
      // 1 × 0.05 × 0.42 × 0.58 = 0.01218; mid (0.40 + 0.42) / 2 = 0.41 → spread 0.01
      assert.deepEqual(
        c.components.map((x) => [x.name, x.usd]),
        [
          ["spread", 0.01],
          ["impact", 0],
          ["fees", 0.01218],
          ["delay", 0],
          ["other", 0],
        ],
      );
      const r = await expectedValue(db, ids[0], "yes", 1, T0 + 1_000, await costModelFromDb(db));
      assert.ok(r?.evaluable && r.netEv);
      assert.equal(r.netEv.perContract, Math.round((r.ev.perContract - 0.01218) * 1e4) / 1e4);
      assert.equal(r.netEv.basis, "after fees and execution costs");
      const stale = await estimateCostsAt(db, ids[0], "yes", 1, T0 + 10 * 60_000);
      assert.deepEqual(stale, { available: false, reason: "stale order book: feed_not_confirmed" });
      const maker = await estimateCostsAt(db, ids[0], "yes", 1, T0 + 1_000, "maker");
      assert.ok(maker.available && maker.maker);
      assert.deepEqual(
        [maker.averagePrice, maker.components.find((x) => x.name === "fees")?.usd],
        [0.4, 0],
      );
    });
    void it("liquidity_profile and the liquidity slate from stored data, as of then", async () => {
      const p = await liquidityProfile(db, ids[0], T0 + 1_000);
      assert.ok(p?.profile && p.capacity);
      // one 10-contract ask level, 2¢ spread, nothing measured about its reliability
      assert.deepEqual(
        [p.label, p.profile.ask.totalContracts, p.profile.ask.concentration],
        ["thin", 10, 1],
      );
      assert.deepEqual(
        [p.capacity.displayedDepth, p.capacity.usableDepth, p.capacity.depthDiscount],
        [10, 5, "unmeasured depth counted at half"],
      );
      // the consensus prices the Dolphins at 0.4003 against a 0.42 ask: no size has positive net EV
      assert.deepEqual(
        [p.capacity.central, p.capacity.conservative, p.evLabel],
        [0, 0, "no approved signal"],
      );
      assert.deepEqual(
        [p.sources.specVersion, p.sources.costModel, p.sources.feeScheduleVersion],
        [1, "costs-016/1", 2],
      );
      assert.deepEqual([p.recent.tradeCount, p.reliability.fragileShare], [0, null]);
      // as_of filtering: once the feed has stopped confirming, the same contract is not tradeable
      const stale = await liquidityProfile(db, ids[0], T0 + 10 * 60_000);
      assert.deepEqual(
        [stale?.label, stale?.reasons, stale?.capacity],
        ["not tradeable", ["stale data: feed_not_confirmed"], null],
      );
      const slate = await liquiditySlate(db, T0 + 1_000);
      assert.equal(slate.contracts, 2);
      assert.deepEqual(
        slate.rows.map((r) => [r.label, r.conservativeCapacity, r.evLabel]),
        [
          ["thin", 5, "no approved signal"],
          ["thin", 0, "no approved signal"],
        ],
      );
    });
    void it("size_position and the sized slate from stored data: the consensus is never sized", async () => {
      const pf = paperPortfolio(10_000);
      // the committed settings (version 1) are in no-trades mode
      const byDefault = await sizePosition(db, ids[0], "yes", T0 + 1_000, pf);
      assert.ok(byDefault && byDefault.contracts === 0);
      assert.match(byDefault.reason ?? "", /^settings version 1 is set to no trades: /);
      // with sizing switched on, the zero comes from the label: no approved signal
      const on = [
        {
          ...readSettings().versions[0],
          version: 2,
          settings: { ...readSettings().versions[0].settings, mode: "sized" as const },
        },
      ];
      const sized = await sizePosition(db, ids[0], "yes", T0 + 1_000, pf, on);
      assert.deepEqual(
        [
          sized?.contracts,
          sized?.reason,
          sized?.sources["settingsVersion"],
          sized?.sources["specVersion"],
        ],
        [0, 'the EV label is "no approved signal": only "positive" is sized', 2, 1],
      );
      const slate = await sizeSlateAt(db, T0 + 1_000, pf, on);
      assert.deepEqual([slate?.sized, slate?.leftOut.length, slate?.settingsVersion], [[], 2, 2]);
      // before any settings version exists, nothing is sized
      const early = await sizePosition(db, ids[0], "yes", T0 + 1_000, pf, []);
      assert.equal(early?.reason, "no risk settings in force at as_of");
    });
  },
);
