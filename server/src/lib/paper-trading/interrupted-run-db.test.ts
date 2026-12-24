/**
 * An engine run that stops at any of its writes leaves nothing behind, and
 * the next run gives the same result once. A trigger on every table a run
 * writes counts the rows and fails at the chosen one.
 */

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { eventsOf } from "../ledger/store.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { micro } from "../pnl/dec.ts";
import { createPaperAccount } from "./accounts.ts";
import { book, CID, heartbeat, seedContract, settle, trade, WIPE } from "./paper-db-fake.ts";
import { placeOrder } from "./place.ts";
import { confirmedPreview } from "./preview-fixture.ts";
import { runPaperEngine } from "./tick.ts";
import type { OrderRequest } from "./types.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
const T = Date.parse("2026-11-29T15:00:00Z");
const TABLES = [
  "paper_sim_order_events",
  "paper_sim_order_rests",
  "paper_sim_fills",
  "ledger_events",
  "paper_sim_runs",
];

void describe(
  "an engine run interrupted at any write",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const rows = async () => {
      const out: Record<string, number> = {};
      for (const t of TABLES) {
        const r = await db.execute<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM ${sql.identifier(t)}`,
        );
        out[t] = r.rows[0]?.n ?? -1;
      }
      return out;
    };
    /** Fail at the nth row written from now on; 0 never fails. The count survives a rollback. */
    const failAt = async (n: number) => {
      await db.execute(sql`SELECT setval('test_write_no', 1, false)`);
      await db.execute(
        sql.raw(`CREATE OR REPLACE FUNCTION test_stop() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF nextval('test_write_no') = ${String(n)} THEN RAISE EXCEPTION 'stopped here'; END IF;
            RETURN NEW;
          END $$`),
      );
    };
    const drop = async () => {
      for (const t of TABLES)
        await db.execute(sql`DROP TRIGGER IF EXISTS test_stop ON ${sql.identifier(t)}`);
      await db.execute(sql`DROP FUNCTION IF EXISTS test_stop()`);
      await db.execute(sql`DROP SEQUENCE IF EXISTS test_write_no`);
    };
    const run = (to: number) => runPaperEngine(db, vault, "live_paper", to);
    /** Stop the run at each of its writes in turn, then let it finish. @returns the finished run and its writes */
    const everyStop = async (to: number) => {
      const start = await rows();
      for (let n = 1; ; n++) {
        await failAt(n);
        let done: Awaited<ReturnType<typeof run>> | null = null;
        try {
          done = await run(to);
        } catch {
          assert.deepEqual(await rows(), start, `stopped at write ${String(n)}`);
        }
        if (!done) continue;
        const end = await rows();
        const written = TABLES.reduce((a, t) => a + (end[t] ?? 0) - (start[t] ?? 0), 0);
        assert.equal(written, n - 1, "every write was stopped once");
        return { done, end, start };
      }
    };

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
    });
    beforeEach(async () => {
      await db.execute(WIPE);
      await drop();
      await seedContract(db, T - 86_400_000);
      await heartbeat(db, T - 1000);
      await book(db, T - 1000, [["0.49", "5000"]], [["0.50", "5000"]]);
      await createPaperAccount(db, vault, {
        id: "paper-a",
        mode: "live_paper",
        strategy: "A",
        capital: micro("10000"),
        venue: "polymarket",
        at: T - 500,
      });
    });
    after(async () => {
      await drop();
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("order states, rests, a partial fill, the ledger, a settlement and the run are saved whole and once", async () => {
      const o: OrderRequest = {
        accountId: "paper-a",
        contractId: CID,
        side: "buy",
        kind: "limit",
        quantity: micro("400"),
        limitPrice: micro("0.35"),
        tif: "GTC",
        expiresAt: null,
        links: null,
        previewId: null,
      };
      const previewId = await confirmedPreview(db, o, T);
      assert.equal((await placeOrder(db, { ...o, previewId }, T, "live_paper")).state, "accepted");
      await db.execute(sql`CREATE SEQUENCE test_write_no`);
      await failAt(0);
      for (const t of TABLES)
        await db.execute(
          sql`CREATE TRIGGER test_stop BEFORE INSERT ON ${sql.identifier(t)} FOR EACH ROW EXECUTE FUNCTION test_stop()`,
        );
      const held = async (type: string) =>
        (await eventsOf(db, "paper-a"))
          .filter((e) => e.type === type)
          .reduce((a, e) => a + (e.quantity ?? 0), 0);

      await heartbeat(db, T + 1800);
      await trade(db, T + 3000, "0.34", "100");
      const first = await everyStop(T + 5000);
      assert.equal(first.done.fills, 1);
      assert.equal(first.end["paper_sim_order_rests"], 1);
      assert.equal(await held("fill"), 100);

      await heartbeat(db, T + 6000);
      await trade(db, T + 7000, "0.34", "50");
      await settle(db, T + 8000, "1");
      const second = await everyStop(T + 9000);
      assert.deepEqual([second.done.fills, second.done.settlements], [1, 1]);
      assert.equal(await held("fill"), 150);
      // the same window again writes only its own run record
      await failAt(0);
      const again = await run(T + 9000);
      assert.deepEqual([again.fills, again.settlements, again.changes], [0, 0, 0]);
      assert.equal(await held("fill"), 150);
    });
  },
);
