import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { venueTopOfBook, venueTrades } from "../../db/schema/venue-data-books.ts";
import { makerFillProbability } from "../costs/fill-prob.ts";
import { bucketOf, priceRisk } from "../uncertainty/price.ts";
import {
  contractsWithTops,
  forgetTopSeries,
  makerFillAt,
  priceRiskAt,
  readTopSeries,
  TOPS_BATCH,
} from "../uncertainty/read.ts";
import { LOOKBACK_MS, sizedTops, tradesOf } from "./read.ts";
import { MIN_EVENTS, venueReliability } from "./reliability-read.ts";
import { quoteStability, resilience, type EventFilter } from "./reliability.ts";

/** Against a real, migrated Postgres: runs only when VENUE_TEST_DATABASE_URL is set. */
const url = process.env["VENUE_TEST_DATABASE_URL"];
const VENUE = "polymarket";
const NOW = Date.parse("2026-12-20T00:00:00Z");
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

void describe(
  "venue-wide measures a batch of contracts at a time (2026-12-24)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(sql`TRUNCATE venue_top_of_book, venue_trades`);
      let s = 7;
      const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
      const tops: (typeof venueTopOfBook.$inferInsert)[] = [];
      const trades: (typeof venueTrades.$inferInsert)[] = [];
      // More contracts than two batches; some rows quarantined or outside the window
      for (let c = 0; c < TOPS_BATCH * 2 + 9; c++) {
        const base = { venue: VENUE, contractId: `${String(c * 7919)}x` };
        let t = NOW - LOOKBACK_MS - 3_600_000 + c * 1_000;
        for (let k = 0; k < 160; k++) {
          t += 1 + Math.floor(r() * (k % 3 ? 20_000 : 3 * 3_600_000));
          const ask = 0.3 + Math.floor(r() * 6) / 100;
          const at = new Date(t);
          const quarantinedAt = r() < 0.03 ? at : null;
          tops.push({
            ...base,
            venueTs: at,
            receivedAt: at,
            bestBid: (ask - 0.01 * (1 + Math.floor(r() * 5))).toFixed(2),
            bestAsk: r() < 0.03 ? null : ask.toFixed(2),
            bidSize: "10",
            askSize: String(5 + Math.floor(r() * 200)),
            termsEffectiveDate: "2026-09-01",
            quarantinedAt,
          });
          if (r() < 0.4)
            trades.push({
              ...base,
              venueTs: new Date(t + 2_500),
              receivedAt: new Date(t + 2_500),
              price: ask.toFixed(2),
              priceNative: ask.toFixed(2),
              size: String(1 + Math.floor(r() * 100)),
              termsEffectiveDate: "2026-09-01",
              quarantinedAt,
            });
        }
      }
      for (let i = 0; i < tops.length; i += 500)
        await db.insert(venueTopOfBook).values(tops.slice(i, i + 500));
      for (let i = 0; i < trades.length; i += 500)
        await db.insert(venueTrades).values(trades.slice(i, i + 500));
      forgetTopSeries();
    });
    after(async () => {
      await db.execute(sql`TRUNCATE venue_top_of_book, venue_trades`);
      forgetTopSeries();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("the price risk is the same as over one read of everything", async () => {
      const ids = await contractsWithTops(db, VENUE, NOW - LOOKBACK_MS, NOW);
      assert.ok(ids.length > TOPS_BATCH * 2);
      const series = await readTopSeries(db, VENUE, NOW);
      const whole = priceRisk(series);
      assert.ok(whole.tight.pairs > 0 && whole.medium.pairs > 0 && whole.wide.pairs > 0);
      assert.deepEqual(await priceRiskAt(db, VENUE, NOW), whole);
      const fill = makerFillProbability(series);
      assert.ok(fill.pairs > 0 && fill.probability > 0);
      assert.deepEqual(await makerFillAt(db, VENUE, NOW), fill);
      assert.deepEqual(await makerFillAt(db, "no-such-venue", NOW), { probability: 0, pairs: 0 });
      assert.equal(await priceRiskAt(db, "no-such-venue", NOW), null);
    });

    void it("the reliability is the same as over one read of everything, in total and by level", async () => {
      const [tops, trades] = await Promise.all([
        sizedTops(db, VENUE, NOW - LOOKBACK_MS, NOW),
        tradesOf(db, VENUE, NOW - LOOKBACK_MS, NOW),
      ]);
      const whole = (only?: EventFilter) => {
        const parts = [...tops].map(([id, rows]) => ({
          q: quoteStability(rows, trades.get(id) ?? [], NOW, only),
          z: resilience(rows, trades.get(id) ?? [], NOW, only),
        }));
        const sum = (f: (p: (typeof parts)[number]) => number) =>
          parts.reduce((a, p) => a + f(p), 0);
        const [appearances, refillEvents] = [sum((p) => p.q.appearances), sum((p) => p.z.events)];
        assert.ok(appearances >= MIN_EVENTS && refillEvents >= MIN_EVENTS);
        const times = parts
          .flatMap((p) => (p.z.medianRecoveryMs === null ? [] : [p.z.medianRecoveryMs]))
          .sort((a, b) => a - b);
        const perEvent = (f: (p: (typeof parts)[number]) => number | null) =>
          r4(sum((p) => (f(p) ?? 0) * p.z.events) / refillEvents);
        return {
          fragileShare: r4(sum((p) => (p.q.fragileShare ?? 0) * p.q.appearances) / appearances),
          refillShare: perEvent((p) => p.z.refillShare),
          appearances,
          refillEvents,
          dentedEvents: sum((p) => p.z.dentedEvents),
          medianRecoveryMs: times.at(Math.floor(times.length / 2)) ?? null,
          samePriceRefillShare: perEvent((p) => p.z.samePriceRefillShare),
          medianPriceMove: perEvent((p) => p.z.medianPriceMove),
        };
      };
      const level =
        (b: string): EventFilter =>
        (x) =>
          bucketOf(
            x.bid === null || x.bid === undefined || x.ask === null ? null : x.ask - x.bid,
          ) === b;
      const { pulledBeforeTrade, byLevel, ...pooled } = await venueReliability(db, VENUE, NOW);
      assert.ok(pulledBeforeTrade !== null);
      assert.deepEqual(pooled, whole());
      for (const b of ["tight", "medium", "wide"] as const)
        assert.deepEqual(byLevel[b], whole(level(b)), b);
    });
  },
);
