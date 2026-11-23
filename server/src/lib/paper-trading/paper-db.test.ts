import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { getExposure } from "../exposure/get-exposure.ts";
import { eventsOf } from "../ledger/store.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { micro, text } from "../pnl/dec.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { createPaperAccount, paperAccountsOf, resetPaperAccount } from "./accounts.ts";
import { ordersOf } from "./orders-read.ts";
import {
  book,
  CID,
  heartbeat,
  seedContract,
  settle,
  status,
  trade,
  WIPE,
} from "./paper-db-fake.ts";
import { confirmedPreview } from "./preview-fixture.ts";
import { placeOrder as place } from "./place.ts";
import { requestCancel } from "./store.ts";
import { runPaperEngine } from "./tick.ts";
import type { OrderRequest } from "./types.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
const T = Date.parse("2026-11-29T15:00:00Z");
const buy = (accountId: string, over: Partial<OrderRequest> = {}): OrderRequest => ({
  accountId,
  contractId: CID,
  side: "buy",
  kind: "market",
  quantity: micro("150"),
  limitPrice: null,
  tif: "IOC",
  expiresAt: null,
  links: null,
  previewId: null,
  ...over,
});

/** Place a live paper order the way Task 028 does: from a confirmed preview that matches it. */
const placeOrder = async (db: DB, o: OrderRequest, t: number, mode: "live_paper") =>
  place(db, { ...o, previewId: await confirmedPreview(db, o, t) }, t, mode);

void describe(
  "paper trading on stored data (Task 027)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const run = (to: number) => runPaperEngine(db, vault, "live_paper", to);
    const fillsOf = async (id: string) =>
      (await eventsOf(db, id))
        .filter((e) => e.type === "fill")
        .map((e) => `${String(e.quantity)}@${String(e.price)}`);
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
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("opens an account with the owner's capital; a market buy is accepted, fills after the latency and is in the ledger", async () => {
      await createPaperAccount(db, vault, {
        id: "paper-a",
        mode: "live_paper",
        strategy: "A",
        capital: micro("10000"),
        venue: "polymarket",
        at: T - 500,
      });
      const p = await placeOrder(db, buy("paper-a"), T, "live_paper");
      assert.deepEqual([p.state, p.reasons], ["accepted", []]);
      await heartbeat(db, T + 1500);
      const r = await run(T + 5000);
      assert.equal(r.fills, 2);
      const es = await eventsOf(db, "paper-a");
      assert.deepEqual(
        es.map((e) => `${e.type} ${String(e.amount)}`),
        ["deposit 10000", "fill -50", "fee -1.25", "fill -26", "fee -0.624"],
      );
      assert.ok(es.every((e) => e.source === "paper"));
      assert.equal(es[1].venueTime, T + 2000);
      assert.equal(es[1].links?.paper?.settingsVersion, 1);
      const o = (await ordersOf(db, "live_paper"))[0];
      assert.equal(o.order.state, "filled");
    });

    void it("Tasks 023, 024 and 026 read the paper account with no change to their code", async () => {
      const at = T + 5000;
      const pnl = await getPnl(db, "paper", "season", null, at, "exit", at);
      assert.deepEqual(
        pnl.accounts.map((a) => a.accountId),
        ["paper-a"],
      );
      const e = await getExposure(db, "paper", at);
      assert.equal(e.accounts, 1);
      const risk = await riskStatusAt(db, "paper", at, at);
      assert.equal(risk.accounts, 1);
    });

    void it("own impact carries across runs and accounts: the next paper buy cannot take the depth already taken", async () => {
      await createPaperAccount(db, vault, {
        id: "paper-b",
        mode: "live_paper",
        strategy: "B",
        capital: micro("10000"),
        venue: "polymarket",
        at: T + 6000,
      });
      await placeOrder(db, buy("paper-b", { quantity: micro("100") }), T + 10_000, "live_paper");
      await heartbeat(db, T + 11_000);
      await run(T + 15_000);
      assert.deepEqual(await fillsOf("paper-b"), ["50@0.52"]);
    });

    void it("a resting order fills a share on a trade at its price and all of a trade through it; the owner's cancel ends it", async () => {
      const p = await placeOrder(
        db,
        buy("paper-a", {
          kind: "limit",
          limitPrice: micro("0.45"),
          tif: "GTC",
          quantity: micro("20"),
        }),
        T + 20_000,
        "live_paper",
      );
      assert.equal(p.state, "accepted");
      await heartbeat(db, T + 21_000);
      await book(db, T + 21_000, [["0.45", "300"]], [["0.47", "100"]]);
      await trade(db, T + 22_500, "0.45", "100");
      await trade(db, T + 23_000, "0.44", "5");
      await requestCancel(db, p.orderId, T + 24_000, "cancelled by the owner");
      await trade(db, T + 25_000, "0.40", "100");
      await run(T + 30_000);
      assert.deepEqual((await fillsOf("paper-a")).slice(2), ["10@0.45", "5@0.45"]);
      const o = (await ordersOf(db, "live_paper")).find((x) => x.order.id === p.orderId);
      assert.equal(o?.order.state, "cancelled");
    });

    void it("rejects with every reason and records it", async () => {
      await status(db, T + 31_000, "paused");
      const p = await placeOrder(
        db,
        buy("paper-a", { kind: "limit", limitPrice: micro("0.455"), tif: "GTC" }),
        T + 32_000,
        "live_paper",
      );
      assert.equal(p.state, "rejected");
      assert.deepEqual(p.reasons, [
        "market not open (paused)",
        "the limit price is not on the tick size",
      ]);
      const zero = await placeOrder(db, buy("paper-a", { quantity: 0n }), T + 32_500, "live_paper");
      assert.equal(zero.state, "rejected"); // recorded, not thrown
      assert.ok(zero.reasons.includes("the quantity must be positive"));
      await status(db, T + 33_000, "open");
    });

    void it("settlement pays held positions what the venue paid and cancels working orders", async () => {
      const p = await placeOrder(
        db,
        buy("paper-a", {
          kind: "limit",
          limitPrice: micro("0.30"),
          tif: "GTC",
          quantity: micro("10"),
        }),
        T + 34_000,
        "live_paper",
      );
      assert.equal(p.state, "accepted");
      await heartbeat(db, T + 35_000);
      await settle(db, T + 40_000, "1");
      await run(T + 50_000);
      const o = (await ordersOf(db, "live_paper")).find((x) => x.order.id === p.orderId);
      assert.equal(o?.order.state, "cancelled");
      const paid = (await eventsOf(db, "paper-a")).filter((e) => e.type === "settlement");
      assert.deepEqual(
        paid.map((e) => [e.quantity, e.amount]),
        [[165, 165]],
      );
      await run(T + 60_000); // settling again adds nothing
      assert.equal(
        (await eventsOf(db, "paper-a")).filter((e) => e.type === "settlement").length,
        1,
      );
    });

    void it("Task 028's rule: no order without a confirmed, valid, unused preview that it matches", async () => {
      const t = T + 65_000;
      const o = buy("paper-a", {
        kind: "limit",
        limitPrice: micro("0.30"),
        tif: "GTC",
        quantity: micro("10"),
      });
      const none = await place(db, o, t, "live_paper");
      assert.ok(
        none.reasons.includes(
          "no trade preview: every paper order needs a confirmed, valid preview (Task 028)",
        ),
      );
      const unconfirmed = await confirmedPreview(db, o, t, { confirmed: false });
      assert.ok(
        (await place(db, { ...o, previewId: unconfirmed }, t, "live_paper")).reasons.includes(
          "the trade preview was not confirmed",
        ),
      );
      const old = await confirmedPreview(db, o, t - 120_000);
      assert.ok(
        (await place(db, { ...o, previewId: old }, t, "live_paper")).reasons.some((r) =>
          r.startsWith("the trade preview expired at"),
        ),
      );
      const other = await confirmedPreview(db, { ...o, quantity: micro("20") }, t);
      assert.ok(
        (await place(db, { ...o, previewId: other }, t, "live_paper")).reasons.includes(
          "the order does not match its trade preview (size)",
        ),
      );
      const once = await confirmedPreview(db, o, t);
      await place(db, { ...o, previewId: once }, t, "live_paper");
      const twice = await place(db, { ...o, previewId: once }, t + 1, "live_paper");
      assert.equal(twice.state, "rejected");
      assert.ok(
        twice.reasons.some((r) => r.startsWith("the trade preview was already used by order")),
      );
    });

    void it("reset archives the old account and opens its replacement; the old one takes no orders", async () => {
      await resetPaperAccount(db, vault, "paper-b", {
        newId: "paper-b2",
        at: T + 70_000,
        note: "restart B",
      });
      const all = await paperAccountsOf(db, "live_paper");
      assert.equal(all.find((a) => a.account.id === "paper-b")?.replacedBy, "paper-b2");
      assert.equal(
        text(all.find((a) => a.account.id === "paper-b2")?.startingCapital ?? 0n),
        "10000.000000",
      );
      const p = await placeOrder(db, buy("paper-b"), T + 71_000, "live_paper");
      assert.ok(
        p.reasons.includes("the paper account is archived (reset): orders go to its replacement"),
      );
      assert.equal((await eventsOf(db, "paper-b")).length > 0, true); // history kept
    });
  },
);
