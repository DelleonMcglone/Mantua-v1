import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { venueBookSnapshots } from "../../db/schema/venue-data-books.ts";
import { book, CID, heartbeat, seedContract, WIPE } from "./paper-db-fake.ts";
import { readReplayConfig } from "./replay-orders.ts";
import { replay } from "./replay.ts";

// gate 029 (2026-11-23): in production no replayed contract had a spec at the window's start,
// so every order was dropped. Each order now reads the spec in force at its own time.
const url = process.env["VENUE_TEST_DATABASE_URL"];
const T0 = Date.parse("2026-11-29T15:00:00Z");
const W = 60_000;
const MID = T0 + 25_000; // the contract's first spec arrives here, mid-window
const BARE = "replay-test-contract-without-a-spec";
const TABLES = ["ledger_events", "paper_sim_orders", "paper_sim_fills", "portfolio_accounts"];
const count = async (db: DB, table: string) =>
  (
    (await db.execute(sql.raw(`SELECT count(*)::int AS n FROM public."${table}"`))).rows[0] as {
      n: number;
    }
  ).n;
const bareBook = (db: DB, at: number) =>
  db.insert(venueBookSnapshots).values({
    venue: "polymarket",
    contractId: BARE,
    marketId: "bare-market",
    venueTs: new Date(at),
    receivedAt: new Date(at),
    source: "stream",
    bids: [["0.40", "100"]],
    asks: [["0.42", "100"]],
    termsEffectiveDate: "2026-11-01",
  });

void describe(
  "replay reads each order's spec as of its own time (Task 027, gate 029)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(WIPE);
      await seedContract(db, MID);
      for (const at of [T0 + 1000, T0 + 20_000, T0 + 30_000, T0 + 45_000]) {
        await heartbeat(db, at);
        await book(db, at, [["0.49", "200"]], [["0.51", "100"]]);
        await bareBook(db, at);
      }
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("plans the mid-window contract from its spec's arrival on, counts the rest by reason, keeps nothing", async () => {
      const before = await Promise.all(TABLES.map((t) => count(db, t)));
      const c = {
        ...readReplayConfig(),
        lookbackDays: W / 86_400_000,
        orders: 40,
        minBooks: 1,
        restingHoldMs: 5000,
      };
      const ro = new pg.Pool({
        connectionString: url,
        options: "-c default_transaction_read_only=on",
      });
      const r = await replay(drizzle({ client: ro, schema }), c, T0 + W).finally(() => ro.end());
      const why = JSON.stringify({ planned: r.planned, skipped: r.skipped });
      assert.ok(r.planned > 0, why);
      assert.ok(
        r.placed.every((p) => p.contractId === CID && p.at >= MID),
        JSON.stringify(r.placed.map((p) => [p.contractId, p.at - T0])),
      );
      assert.ok(r.skipped.no_spec > 0, why);
      const skipped = Object.values(r.skipped).reduce((a, b) => a + b, 0);
      assert.equal(r.planned + skipped, r.requested, why);
      assert.equal(r.requested, 40);
      // rolled back: nothing durable written, and no order placed anywhere
      assert.deepEqual(await Promise.all(TABLES.map((t) => count(db, t))), before);
      assert.equal(await count(db, "paper_sim_orders"), 0);
    });
  },
);
