import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { venueBookSnapshots } from "../../db/schema/venue-data-books.ts";
import { accuracyRows } from "./accuracy.ts";
import { contractsWithBooks, storedAccuracyRows, storedBooks } from "./accuracy-read.ts";

/** Against a real Postgres with migration 0042: runs only when VENUE_TEST_DATABASE_URL is set. */
const url = process.env["VENUE_TEST_DATABASE_URL"];
const VENUE = "polymarket";
const T0 = Date.parse("2026-11-17T00:00:00Z");
const WEEK = 7 * 86_400_000;
const H = 5 * 60_000;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Native levels: price and size strings, best first. */
function side(r: () => number, best: number, dir: 1 | -1): [string, string][] {
  const n = 1 + Math.floor(r() * 5);
  return Array.from({ length: n }, (_, i) => [
    (best + dir * i * 0.01).toFixed(2),
    String(10 + Math.floor(r() * 300)),
  ]);
}

void describe(
  "cost-accuracy rows a batch of contracts at a time (2026-11-24)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(16016)");
      await db.execute(sql`TRUNCATE venue_book_snapshots`);
      const r = rng(16);
      const rows: (typeof venueBookSnapshots.$inferInsert)[] = [];
      // 23 contracts: ids that sort as text, not as numbers; some books outside the
      // window, quarantined, on another venue, and one contract quarantined throughout
      for (let c = 0; c < 23; c++) {
        const id = `${String(c * 7919)}x`;
        let t = T0 - 3_600_000;
        while (t < T0 + WEEK + 3_600_000) {
          t += Math.floor(r() * (r() < 0.7 ? 4 * 60_000 : 40 * 60_000)) + 1;
          const ask = 0.3 + Math.floor(r() * 40) / 100;
          rows.push({
            venue: r() < 0.03 ? "other" : VENUE,
            contractId: id,
            marketId: `m${String(c)}`,
            venueTs: new Date(t),
            receivedAt: new Date(t),
            source: "rest",
            bids: side(r, ask - 0.01 - Math.floor(r() * 4) / 100, -1),
            asks: side(r, ask, 1),
            termsEffectiveDate: "2026-09-01",
            quarantinedAt: c === 5 || r() < 0.03 ? new Date(t) : null,
          });
        }
      }
      for (let i = 0; i < rows.length; i += 500)
        await db.insert(venueBookSnapshots).values(rows.slice(i, i + 500));
    });
    after(async () => {
      await db.execute(sql`TRUNCATE venue_book_snapshots`);
      await lock?.query("select pg_advisory_unlock(16016)");
      lock?.release();
      await pool.end();
    });

    void it("the same rows, in the same order, as one read of every book, at every batch size", async () => {
      const delay = (b: string) => (b === "tight" ? { expected: 0.001, sd: 0.004 } : null);
      const whole = accuracyRows(VENUE, await storedBooks(db, VENUE, T0, T0 + WEEK), H, delay);
      assert.ok(whole.length > 1_000, `enough rows to compare (${String(whole.length)})`);
      for (const batch of [1, 3, 8, 50])
        assert.deepEqual(
          await storedAccuracyRows(db, VENUE, T0, T0 + WEEK, H, delay, undefined, batch),
          whole,
          `batch ${String(batch)}`,
        );
    });

    void it("lists contracts in the read's order, and leaves out a contract whose books are all quarantined", async () => {
      const ids = await contractsWithBooks(db, VENUE, T0, T0 + WEEK);
      assert.equal(ids.length, 22);
      assert.ok(!ids.includes(`${String(5 * 7919)}x`));
      const series = await storedBooks(db, VENUE, T0, T0 + WEEK);
      assert.equal(series.length, ids.length);
      const batched = await storedBooks(db, VENUE, T0, T0 + WEEK, ids.slice(0, 4));
      assert.deepEqual(batched, series.slice(0, 4));
    });
  },
);
