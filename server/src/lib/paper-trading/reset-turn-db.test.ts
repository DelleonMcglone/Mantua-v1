/**
 * A reset takes the paper order book's turn and is saved whole: an order
 * being placed on the account at that moment gets its cancel request, and
 * a reset that fails leaves nothing behind.
 */

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { simCancelRequests } from "../../db/schema/paper-trading.ts";
import { accountsOf } from "../ledger/store.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { micro } from "../pnl/dec.ts";
import { createPaperAccount, paperAccountsOf, resetPaperAccount } from "./accounts.ts";
import { ordersOf } from "./orders-read.ts";
import { book, CID, heartbeat, seedContract, WIPE } from "./paper-db-fake.ts";
import { placeOrder } from "./place.ts";
import { confirmedPreview } from "./preview-fixture.ts";
import { runPaperEngine } from "./tick.ts";
import { paperTurn } from "./turn.ts";
import type { OrderRequest } from "./types.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
const T = Date.parse("2026-11-29T15:00:00Z");

void describe(
  "a paper account reset and the paper order book's turn",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url, max: 10 });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const order = async (t: number): Promise<OrderRequest> => {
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
      return { ...o, previewId: await confirmedPreview(db, o, t) };
    };
    const reset = (at: number, newId = "paper-a2", v = vault) =>
      resetPaperAccount(db, v, "paper-a", { newId, at, note: "test" });
    const cancels = () => db.select().from(simCancelRequests);

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
    });
    beforeEach(async () => {
      await db.execute(WIPE);
      await seedContract(db, T - 86_400_000);
      await heartbeat(db, T - 1000);
      await book(db, T - 1000, [["0.49", "5000"]], [["0.50", "5000"]]);
      await createPaperAccount(db, vault, {
        id: "paper-a",
        mode: "live_paper",
        strategy: "A",
        capital: micro("10000"),
        venue: "polymarket",
        at: T - 5000,
      });
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("an order still being placed when the reset arrives is cancelled with the account", async () => {
      const o = await order(T);
      let resetting: Promise<unknown> = Promise.resolve();
      const placed = await paperTurn(db, "live_paper", async (tx) => {
        const p = await placeOrder(tx, o, T, "live_paper");
        // the reset's own clock reads a moment before the order it waits for
        resetting = reset(T - 100);
        resetting.catch(() => undefined);
        // long enough for a reset that does not wait to finish
        await new Promise((r) => setTimeout(r, 500));
        return p;
      });
      await resetting;
      assert.equal(placed.state, "accepted");
      assert.deepEqual(
        (await cancels()).map((c) => [String(c.orderId), c.reason]),
        [[placed.orderId, "account reset"]],
      );
      await heartbeat(db, T + 1800);
      await runPaperEngine(db, vault, "live_paper", T + 5000);
      assert.equal((await ordersOf(db, "live_paper"))[0].order.state, "cancelled");
    });

    void it("orders and a reset sent at once: every accepted order has its cancel request", async () => {
      const orders = await Promise.all(Array.from({ length: 6 }, () => order(T)));
      await Promise.all([
        ...orders.map((o) => placeOrder(db, { ...o, quantity: micro("400") }, T, "live_paper")),
        reset(T),
      ]);
      const accepted = (await ordersOf(db, "live_paper"))
        .filter((x) => x.order.state === "accepted")
        .map((x) => x.order.id);
      assert.deepEqual((await cancels()).map((c) => String(c.orderId)).sort(), accepted.sort());
    });

    void it("a reset that fails part-way leaves no cancel, no account and no archive", async () => {
      await placeOrder(db, await order(T), T, "live_paper");
      const broken = {
        ...vault,
        seal: () => {
          throw new Error("no key");
        },
        tag: () => {
          throw new Error("no key");
        },
      };
      await assert.rejects(reset(T + 1000, "paper-a2", broken), /no key/);
      assert.equal((await cancels()).length, 0);
      assert.deepEqual(
        (await accountsOf(db, "paper")).map((a) => a.id),
        ["paper-a"],
      );
      assert.equal((await reset(T + 2000)).id, "paper-a2");
      assert.equal((await cancels()).length, 1);
    });

    void it("two resets at once: one replaces the account, the other says so", async () => {
      const r = await Promise.allSettled([reset(T), reset(T, "paper-a3")]);
      assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
      const no = r.find((x) => x.status === "rejected");
      assert.match(String(no?.reason), /paper-a was already reset into paper-a[23]/);
      assert.equal((await paperAccountsOf(db, "live_paper")).length, 2);
    });
  },
);
