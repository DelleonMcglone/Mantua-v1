/**
 * Outstanding buy orders use up the exposure limits, through the real path
 * (preview record, pre-trade checks, order log, engine, ledger). Equity is
 * 10,000, so the per-position limit is 200 dollars; every order rests at
 * 0.35 under a 0.49 / 0.50 book, and costs 0.361375 a contract with the
 * taker fee it could still pay.
 */

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { sizeTool } from "../assistant/tools-plan.ts";
import { portfolioStateAt } from "../ledger/state-read.ts";
import { eventsOf } from "../ledger/store.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { micro } from "../pnl/dec.ts";
import { createPaperAccount } from "./accounts.ts";
import { auditExposure, renderExposureAudit } from "./exposure-audit.ts";
import { ordersOf } from "./orders-read.ts";
import { book, CID, heartbeat, seedContract, settle, trade, WIPE } from "./paper-db-fake.ts";
import { placeOrder } from "./place.ts";
import { confirmedPreview } from "./preview-fixture.ts";
import { appendTransitions, insertOrder, requestCancel } from "./store.ts";
import { runPaperEngine } from "./tick.ts";
import type { OrderRequest } from "./types.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
const T = Date.parse("2026-11-29T15:00:00Z");
const LIMIT = 200;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

void describe(
  "outstanding buy orders count against the exposure limits",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url, max: 20 });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const order = (quantity: string, over: Partial<OrderRequest> = {}): OrderRequest => ({
      accountId: "paper-a",
      contractId: CID,
      side: "buy",
      kind: "limit",
      quantity: micro(quantity),
      limitPrice: micro("0.35"),
      tif: "GTC",
      expiresAt: null,
      links: null,
      previewId: null,
      ...over,
    });
    const buy = async (quantity: string, t: number, over: Partial<OrderRequest> = {}) => {
      const o = order(quantity, over);
      return placeOrder(db, { ...o, previewId: await confirmedPreview(db, o, t) }, t, "live_paper");
    };
    const account = (id: string) =>
      createPaperAccount(db, vault, {
        id,
        mode: "live_paper",
        strategy: id,
        capital: micro("10000"),
        venue: "polymarket",
        at: T - 500,
      });
    const run = (to: number) => runPaperEngine(db, vault, "live_paper", to);
    /** What the sizing and exposure checks see on the contract. */
    const used = async (t: number) => {
      const s = await portfolioStateAt(db, "paper", t);
      assert.ok(s.ok, s.ok ? "" : s.reason);
      return s.state.exposureUsd((p) => p.contractId === CID);
    };
    const stateOf = async (id: string) =>
      (await ordersOf(db, "live_paper")).find((x) => x.order.id === id)?.order.state;

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
    });
    beforeEach(async () => {
      await db.execute(WIPE);
      await seedContract(db, T - 86_400_000);
      await heartbeat(db, T - 1000);
      await book(db, T - 1000, [["0.49", "5000"]], [["0.50", "5000"]]);
      await account("paper-a");
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("two resting 140 dollar buys on one contract: the second is refused at the 200 limit", async () => {
      assert.equal((await buy("400", T)).state, "accepted");
      const second = await buy("400", T + 1000);
      assert.equal(second.state, "rejected");
      assert.match(
        second.reasons.join("; "),
        /^check_exposure: maximum per position \(.+\): 289\.1 of 200 dollars$/,
      );
      // 55 dollars are left: an order that fits still passes
      assert.equal((await buy("150", T + 2000)).state, "accepted");
    });

    void it("another account of the same type shares the limit", async () => {
      await account("paper-b");
      // two accounts of 10,000: the limit is 400 dollars
      assert.equal((await buy("1000", T)).state, "accepted");
      assert.equal((await buy("400", T + 1000, { accountId: "paper-b" })).state, "rejected");
    });

    void it("twelve orders sent at the same moment: together they never pass the limit", async () => {
      const orders = await Promise.all(
        Array.from({ length: 12 }, async () => {
          const o = order("250");
          return { ...o, previewId: await confirmedPreview(db, o, T) };
        }),
      );
      const placed = await Promise.all(orders.map((o) => placeOrder(db, o, T, "live_paper")));
      const accepted = placed.filter((p) => p.state === "accepted");
      // each is 90.34 dollars: two fit, a third does not
      assert.equal(accepted.length, 2);
      assert.ok((await used(T)) <= LIMIT);
    });

    void it("a cancel request does not free capacity; the cancellation does", async () => {
      const a = await buy("400", T);
      await requestCancel(db, a.orderId, T + 1000, "cancelled by the owner");
      assert.equal((await buy("400", T + 1500)).state, "rejected");
      await heartbeat(db, T + 1800);
      await run(T + 5000);
      assert.equal(await stateOf(a.orderId), "cancelled");
      assert.equal(await used(T + 5000), 0);
      assert.equal((await buy("400", T + 6000)).state, "accepted");
    });

    void it("an expired order and a rejected one hold nothing", async () => {
      const gtd = await buy("400", T, { tif: "GTD", expiresAt: T + 4000 });
      assert.equal(gtd.state, "accepted");
      assert.ok(near(await used(T + 1000), 144.55));
      await heartbeat(db, T + 1800);
      await run(T + 5000);
      assert.equal(await stateOf(gtd.orderId), "expired");
      assert.equal((await buy("900", T + 6000)).state, "rejected");
      assert.equal(await used(T + 6500), 0);
      assert.equal((await buy("400", T + 7000)).state, "accepted");
    });

    void it("a partly filled order counts once: what filled as a holding, the rest as an order", async () => {
      const a = await buy("400", T);
      await heartbeat(db, T + 1800);
      await trade(db, T + 3000, "0.34", "100");
      await run(T + 5000);
      assert.equal(await stateOf(a.orderId), "partially_filled");
      // 100 filled at 0.35 as a maker (no fee) and 300 still working with their share of the reserve
      assert.ok(near(await used(T + 5000), 35 + 144.55 * 0.75));
      assert.equal((await buy("400", T + 6000)).state, "rejected");
      await heartbeat(db, T + 6500);
      await trade(db, T + 7000, "0.34", "1000");
      await run(T + 9000);
      assert.equal(await stateOf(a.orderId), "filled");
      assert.ok(near(await used(T + 9000), 140));
      assert.equal((await buy("400", T + 10_000)).state, "rejected");
    });

    void it("a contract that settles releases its orders", async () => {
      const a = await buy("400", T);
      await heartbeat(db, T + 1800);
      await settle(db, T + 3000, "1");
      await run(T + 5000);
      assert.equal(await stateOf(a.orderId), "cancelled");
      assert.equal(await used(T + 5000), 0);
      assert.equal((await eventsOf(db, "paper-a")).length, 1);
    });

    void it("a request from before a saved engine run still sees what that run filled", async () => {
      await buy("400", T);
      await heartbeat(db, T + 1800);
      await trade(db, T + 3000, "0.34", "1000");
      await run(T + 5000);
      // sent at T + 2500, before the fill, but checked after it was saved
      const late = await buy("400", T + 2500);
      assert.equal(late.state, "rejected");
      assert.match(late.reasons.join(), /maximum per position/);
    });

    void it("orders placed while the engine saves a fill never slip between the order and the holding", async () => {
      await buy("400", T);
      await heartbeat(db, T + 1800);
      await trade(db, T + 3000, "0.34", "1000");
      const [, ...placed] = await Promise.all([
        run(T + 5000),
        ...Array.from({ length: 6 }, (_, k) => buy("400", T + 5000 + k)),
      ]);
      assert.deepEqual(
        placed.map((p) => p.state),
        placed.map(() => "rejected"),
      );
    });

    void it("two engine runs at once: one is saved, and nothing fills twice", async () => {
      await buy("400", T);
      await heartbeat(db, T + 1800);
      await trade(db, T + 3000, "0.34", "1000");
      const runs = await Promise.allSettled([run(T + 5000), run(T + 5000)]);
      const fills = (await eventsOf(db, "paper-a")).filter((e) => e.type === "fill");
      assert.equal(
        fills.reduce((a, e) => a + (e.quantity ?? 0), 0),
        400,
      );
      assert.ok(runs.some((r) => r.status === "fulfilled"));
    });

    void it("an engine run that cannot write the ledger changes no order: its capacity stays taken", async () => {
      const a = await buy("400", T);
      await heartbeat(db, T + 1800);
      await trade(db, T + 3000, "0.34", "1000");
      const broken = {
        ...vault,
        seal: () => {
          throw new Error("no key");
        },
      };
      await assert.rejects(runPaperEngine(db, broken, "live_paper", T + 5000), /no key/);
      assert.equal(await stateOf(a.orderId), "accepted");
      assert.ok(near(await used(T + 5000), 144.55));
      assert.equal((await run(T + 6000)).fills, 1);
      assert.ok(near(await used(T + 6000), 140));
    });

    void it("a market buy spends no more than the limits counted when the price moves first", async () => {
      const a = await buy("380", T, { kind: "market", limitPrice: null, tif: "IOC" });
      assert.equal(a.state, "accepted"); // 190 and a fee of 4.75
      await heartbeat(db, T + 1500);
      await book(db, T + 1500, [["0.58", "5000"]], [["0.60", "5000"]]);
      await run(T + 5000);
      assert.equal(await stateOf(a.orderId), "cancelled");
      const spent = await used(T + 5000);
      assert.ok(spent > 190 && spent <= 194.75, String(spent));
    });

    void it("one preview used by two simultaneous orders backs only one", async () => {
      const o = order("100");
      const previewId = await confirmedPreview(db, o, T);
      const both = await Promise.all(
        [T, T + 1].map((t) => placeOrder(db, { ...o, previewId }, t, "live_paper")),
      );
      assert.deepEqual(both.map((p) => p.state).sort(), ["accepted", "rejected"]);
    });

    void it("fails closed when an outstanding order's exposure cannot be known: no order, no size", async () => {
      const working = async (checks: unknown, filled: string) => {
        const id = await insertOrder(
          db,
          {
            ...order("400"),
            venue: "polymarket",
            mode: "live_paper",
            placedAt: T,
            settingsVersion: 1,
          },
          { checks, predictedCosts: null, decisionMid: null, label: null },
        );
        const x = { orderId: id, at: T, reason: "test" };
        await appendTransitions(db, [{ ...x, state: "accepted", filled: 0n }]);
        if (filled !== "0")
          await appendTransitions(db, [{ ...x, state: "partially_filled", filled: micro(filled) }]);
        return id;
      };
      const bad = await working({ reasons: [] }, "0");
      const why = `the outstanding exposure of paper order ${bad} cannot be determined: it has no recorded reserve`;
      const p = await buy("20", T + 1000);
      assert.deepEqual([p.state, p.reasons], ["rejected", [`check_exposure: ${why}`]]);
      const s = await portfolioStateAt(db, "paper", T + 1000);
      assert.deepEqual([s.ok, s.ok ? null : s.reason], [false, why]);
      await assert.rejects(
        sizeTool.run({ contractId: CID, side: "yes" }, { db, now: T + 1000, accountId: "paper-a" }),
        /cannot be determined/,
      );
      // cancelling it is the way out
      await requestCancel(db, bad, T + 1200, "cancelled by the owner");
      await heartbeat(db, T + 1800);
      await run(T + 5000);
      assert.equal((await buy("20", T + 6000)).state, "accepted");
      const lost = await working({ reserve: "144.550000" }, "100");
      assert.match(
        (await buy("20", T + 7000)).reasons.join(),
        new RegExp(`order ${lost} cannot be determined: it has 100.000000 filled but the ledger`),
      );
    });

    void it("the audit names the past order that did not fit, as of its own placement, and changes nothing", async () => {
      const past = async (t: number) => {
        const id = await insertOrder(
          db,
          {
            ...order("400"),
            venue: "polymarket",
            mode: "live_paper",
            placedAt: t,
            settingsVersion: 1,
          },
          {
            checks: { reserve: "144.550000" },
            predictedCosts: null,
            decisionMid: null,
            label: null,
          },
        );
        await appendTransitions(db, [
          { orderId: id, at: t, state: "accepted", reason: "test", filled: 0n },
        ]);
        return id;
      };
      await past(T);
      const second = await past(T);
      const third = await past(T + 1000);
      const a = await auditExposure(db);
      assert.deepEqual(
        a.over.map((x) => [x.orderId, x.outstandingUsd]),
        [
          [second, 144.55],
          [third, 289.1],
        ],
      );
      assert.deepEqual([a.buysChecked, a.unknown, a.mismatched], [3, [], []]);
      assert.match(renderExposureAudit(a, "now"), /289\.1 of 200 dollars/);
      assert.equal(await stateOf(second), "accepted");
    });

    void it("a failed exposure read is recorded as a rejection", async () => {
      await db.execute(sql`ALTER TABLE portfolio_fx_rates RENAME TO portfolio_fx_rates_away`);
      try {
        const p = await buy("20", T);
        assert.equal(p.state, "rejected");
        assert.ok(p.reasons.includes("check_exposure unavailable"));
        assert.equal(await stateOf(p.orderId), "rejected");
      } finally {
        await db.execute(sql`ALTER TABLE portfolio_fx_rates_away RENAME TO portfolio_fx_rates`);
      }
    });
  },
);
