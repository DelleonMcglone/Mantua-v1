import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { consensusProbabilities } from "../../db/schema/odds-snapshots.ts";
import { venueTrades } from "../../db/schema/venue-data-books.ts";
import { OWNER_SPEC_CONFIRMATIONS } from "../contract-spec/confirmations.ts";
import { input } from "../contract-spec/extract-fake.ts";
import { extractPolymarketSpec } from "../contract-spec/polymarket-extract.ts";
import { saveSpecVersion } from "../contract-spec/store.ts";
import { costModelFromDb } from "../costs/store.ts";
import { mayBePriced } from "../ev/ev-inputs-read.ts";
import { LOOKBACK_MS, sizedTops, tradesOf } from "../liquidity/read.ts";
import { CONTRACTS, KICK, setup } from "../venue-data/feed-fake.ts";
import { pgSink } from "../venue-data/store.ts";
import { assessTrade } from "./assess-read.ts";
import { replayCalls, replayConfig } from "./replay.ts";
import type { ScoredCall } from "./track.ts";
import { settlements } from "./track-read.ts";

/** Against a real, migrated Postgres: runs only when VENUE_TEST_DATABASE_URL is set. */
const url = process.env["VENUE_TEST_DATABASE_URL"];
const HOUR = 3_600_000;
const GAME = "2026_12_MIA_BUF";
const NOW = KICK + 24 * HOUR;
const BEFORE: Record<string, number> = { "kickoff − 24 h": 24 * HOUR, "kickoff − 1 h": HOUR };

void describe(
  "the track-record replay skips only what has no price (2026-12-24)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const winners = CONTRACTS.filter((c) => c.marketKind === "moneyline").map((c) => c.contractId);
    const clear = async () => {
      await db.execute(
        sql`TRUNCATE venue_contracts, venue_contract_status, venue_contract_mappings, venue_book_snapshots, venue_top_of_book, venue_trades, venue_feed_heartbeats, contract_spec_versions, contract_settlements`,
      );
      await db.execute(sql`DELETE FROM consensus_probabilities WHERE canonical_game_id = ${GAME}`);
      await db.execute(
        sql`DELETE FROM canonical_games WHERE home_team_key = 'nfl:BUF' AND away_team_key = 'nfl:MIA'`,
      );
    };
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await clear();
      await db.insert(schema.canonicalGames).values({
        gameId: GAME,
        season: 2026,
        week: 12,
        seasonType: "REG",
        homeTeamKey: "nfl:BUF",
        awayTeamKey: "nfl:MIA",
        kickoffAt: new Date(KICK),
        neutralSite: false,
      });
      const cons = (asOf: number, home: string) => ({
        canonicalGameId: GAME,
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
        .values([cons(KICK - 25 * HOUR, "0.6"), cons(KICK - 2 * HOUR, "0.62")]);
      // Every contract has a fresh book just before both decision times
      const live = setup(KICK - 24 * HOUR - 1_000, pgSink(db));
      await live.feed.discover({ from: KICK - 1, to: KICK + 1 });
      const quote = (cents: number, hash: string) =>
        Object.fromEntries(
          live.ids.map((id, i) => [
            id,
            { bid: `0.${String(cents + i)}`, ask: `0.${String(cents + i + 2)}`, hash },
          ]),
        );
      for (const [cents, hash, wait] of [
        [40, "a", 23 * HOUR],
        [42, "b", 0],
      ] as const) {
        live.setBooks(quote(cents, hash));
        await live.feed.refresh(live.ids);
        await live.feed.heartbeat();
        await live.feed.flush();
        live.tick(wait);
      }
      for (const c of CONTRACTS) {
        const spec = extractPolymarketSpec(
          input(c.marketKind, c.outcomeLabel, {
            contract: c,
            confirmations: OWNER_SPEC_CONFIRMATIONS,
          }),
        );
        const save = (version: number, validFrom: number, complete: boolean) =>
          saveSpecVersion(db, "polymarket", {
            contractId: c.contractId,
            version,
            validFrom,
            rawHash: `h${String(version)}`,
            spec,
            complete,
            missing: complete ? [] : ["edge.tie"],
            diff: null,
            reviewStatus: "initial",
          });
        await save(1, KICK - 48 * HOUR, true);
        // The second winner's rules are incomplete by the later decision time
        if (c.contractId === winners[1]) await save(2, KICK - 3 * HOUR, false);
      }
      await db.insert(schema.contractSettlements).values(
        CONTRACTS.map((c, i) => ({
          venue: "polymarket",
          contractId: c.contractId,
          canonicalGameId: GAME,
          settledAt: new Date(KICK + 4 * HOUR),
          observedAt: new Date(KICK + 4 * HOUR),
          actualPayout: String(i % 2),
          predictedPayout: null,
          predictedReason: "test",
          delayHours: "1",
          judgedForTime: true,
          flags: [],
          statuses: [],
        })),
      );
      await db.insert(venueTrades).values(
        CONTRACTS.flatMap((c, i) =>
          [1, 2, 3].map((h) => ({
            venue: "polymarket",
            contractId: c.contractId,
            venueTs: new Date(KICK - (h + 1) * HOUR),
            receivedAt: new Date(KICK - (h + 1) * HOUR),
            price: "0.42",
            priceNative: "0.42",
            size: String(10 * (i + 1) + h),
            termsEffectiveDate: "2026-09-01",
          })),
        ),
      );
    });
    after(async () => {
      await clear();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("scores the same calls, in the same order, as assessing every contract", async () => {
      const costs = await costModelFromDb(db);
      const opts = { costs, versionsAsOf: NOW };
      const whole: ScoredCall[] = [];
      for (const s of await settlements(db))
        for (const d of replayConfig().decisions) {
          const at = s.kickoff.getTime() - (BEFORE[d] ?? NaN);
          const got = await assessTrade(db, s.contractId, "yes", at, opts);
          const price = got?.facts.price.effective ?? null;
          if (!got || price === null) continue;
          assert.equal(got.assessment.wait, null);
          whole.push({
            call: got.assessment.call,
            predicted: got.facts.ev.netEvPerContract,
            realized: Math.round((Number(s.payout) - price) * 10_000) / 10_000,
          });
        }
      assert.ok(CONTRACTS.length > 2, "the fixture has spreads or totals too");
      assert.equal(whole.length, 3, "one winner at both times, the other at the first");
      assert.deepEqual(await replayCalls(db, NOW, costs), whole);
    });

    void it("never skips a contract that has a price, at any time", async () => {
      const costs = await costModelFromDb(db);
      let [skipped, priced] = [0, 0];
      for (const c of CONTRACTS)
        for (const at of [
          KICK - 49 * HOUR,
          KICK - 24 * HOUR - 1_001,
          KICK - 24 * HOUR,
          KICK - 12 * HOUR,
          KICK - HOUR,
          KICK,
        ]) {
          const may = await mayBePriced(db, c.contractId, at);
          const got = await assessTrade(db, c.contractId, "yes", at, { costs, versionsAsOf: NOW });
          const price = got?.facts.price.effective ?? null;
          if (!may) assert.equal(price, null, `${c.contractId} at ${String(at)}`);
          skipped += may ? 0 : 1;
          priced += price === null ? 0 : 1;
        }
      assert.ok(skipped > 0 && priced > 0);
      assert.equal(await mayBePriced(db, "no-such-contract", KICK), false);
    });

    void it("one contract's changes and trades are the same as its part of the venue's", async () => {
      const [from, to] = [KICK - LOOKBACK_MS, KICK];
      const tops = await sizedTops(db, "polymarket", from, to);
      const trades = await tradesOf(db, "polymarket", from, to);
      assert.ok(tops.size > 1 && trades.size > 1);
      for (const c of CONTRACTS) {
        const id = c.contractId;
        const [oneTops, oneTrades] = [
          await sizedTops(db, "polymarket", from, to, [id]),
          await tradesOf(db, "polymarket", from, to, [id]),
        ];
        assert.deepEqual([...oneTops], tops.has(id) ? [[id, tops.get(id)]] : []);
        assert.deepEqual([...oneTrades], trades.has(id) ? [[id, trades.get(id)]] : []);
      }
    });
  },
);
