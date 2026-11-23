import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { micro } from "../pnl/dec.ts";
import { createPaperAccount } from "./accounts.ts";
import { book, CID, heartbeat, seedContract, WIPE } from "./paper-db-fake.ts";
import { confirmedPreview } from "./preview-fixture.ts";
import { placeOrder } from "./place.ts";
import { readReplayConfig } from "./replay-orders.ts";
import { replay } from "./replay.ts";
import { runPaperEngine } from "./tick.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 29).toString("base64"));
const T = Date.parse("2026-11-29T15:00:00Z");
const TABLES = ["ledger_events", "paper_sim_orders", "paper_sim_fills", "portfolio_accounts"];
const count = async (db: DB, table: string) =>
  (
    (await db.execute(sql.raw(`SELECT count(*)::int AS n FROM public."${table}"`))).rows[0] as {
      n: number;
    }
  ).n;

void describe(
  "historical replay (Task 027)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(WIPE);
      await seedContract(db, T - 86_400_000);
      await heartbeat(db, T - 1000);
      await book(
        db,
        T - 1000,
        [["0.49", "200"]],
        [
          ["0.50", "100"],
          ["0.52", "100"],
        ],
      );
      await heartbeat(db, T + 20_000);
      await book(db, T + 21_000, [["0.48", "300"]], [["0.51", "100"]]);
      // a live paper account with a filled order: the replay must neither see nor change it
      await createPaperAccount(db, vault, {
        id: "paper-live",
        mode: "live_paper",
        strategy: "live",
        capital: micro("10000"),
        venue: "polymarket",
        at: T - 500,
      });
      const order = {
        accountId: "paper-live",
        contractId: CID,
        side: "buy" as const,
        kind: "market" as const,
        quantity: micro("10"),
        limitPrice: null,
        tif: "IOC" as const,
        expiresAt: null,
        links: null,
        previewId: null,
      };
      await placeOrder(
        db,
        { ...order, previewId: await confirmedPreview(db, order, T) },
        T,
        "live_paper",
      );
      await runPaperEngine(db, vault, "live_paper", T + 5000);
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("a replay runs in its own ledger inside a rolled-back transaction: live paper is never read or changed", async () => {
      const before = await Promise.all(TABLES.map((t) => count(db, t)));
      const c = {
        ...readReplayConfig(),
        lookbackDays: 30_900 / 86_400_000,
        orders: 8,
        minBooks: 1,
        restingHoldMs: 5000,
      };
      // over a connection that is read-only by default, as the workflow runs it
      const ro = new pg.Pool({
        connectionString: url,
        options: "-c default_transaction_read_only=on",
      });
      const r = await replay(drizzle({ client: ro, schema }), c, T + 30_000).finally(() =>
        ro.end(),
      );
      assert.ok(
        r.shadowed.includes("ledger_events") && r.shadowed.includes("paper_sim_orders"),
        r.shadowed.join(),
      );
      assert.equal(r.label, "SIMULATED — historical replay");
      assert.ok(r.planned > 0, JSON.stringify({ planned: r.planned, placed: r.placed }));
      assert.equal(r.risk.accounts, 1); // the replay account alone, none of live paper's
      assert.deepEqual(
        r.pnl.map((a) => a.accountId),
        [r.account],
      );
      const afterCounts = await Promise.all(TABLES.map((t) => count(db, t)));
      assert.deepEqual(afterCounts, before);
    });
  },
);
