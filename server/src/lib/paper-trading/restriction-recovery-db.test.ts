/**
 * A drawdown restriction is lifted by winning back what was lost, never by
 * changing the size of the account: not by a reset, a deposit, a
 * withdrawal or another account. Through the real path: resets, ledger,
 * P&L by day and risk status.
 */

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { appendEvents } from "../ledger/store.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { micro } from "../pnl/dec.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { createPaperAccount, resetPaperAccount } from "./accounts.ts";
import {
  book,
  CID,
  heartbeat,
  seedContract,
  settle,
  status as market,
  WIPE,
} from "./paper-db-fake.ts";
import { runPaperEngine } from "./tick.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
const T = Date.parse("2026-12-01T12:00:00Z");
const DAY = 86_400_000;
const MIN = 60_000;
const near = (a: number, b: number, what = "") => {
  assert.ok(Math.abs(a - b) < 1.1e-4, `${what}: ${String(a)}, not ${String(b)}`);
};

void describe(
  "a drawdown restriction and the size of the account",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const open = (id: string, capital: string, at: number) =>
      createPaperAccount(db, vault, {
        id,
        mode: "live_paper",
        strategy: id,
        capital: micro(capital),
        venue: "polymarket",
        at,
      });
    const reset = (oldId: string, newId: string, capital: string, at: number) =>
      resetPaperAccount(db, vault, oldId, { newId, at, note: "test", capital: micro(capital) });
    const event = (
      accountId: string,
      type: "fee" | "deposit" | "withdrawal",
      amount: number,
      venueTime: number,
    ) =>
      appendEvents(db, vault, [
        {
          accountId,
          venue: "polymarket",
          type,
          contractId: null,
          side: null,
          quantity: null,
          price: null,
          amount,
          currency: "USD",
          venueTime,
          source: "paper",
          venueRecordId: null,
          reverses: null,
          estimated: false,
          note: "test",
          links: null,
        },
      ]);
    const lose = (id: string, amount: number, at: number) => event(id, "fee", -amount, at);
    /** Bought at 0.25 and sold at 0.75 at once: half a dollar a contract. */
    const win = (accountId: string, amount: number, venueTime: number) =>
      appendEvents(
        db,
        vault,
        (["buy", "sell"] as const).map((side) => ({
          accountId,
          venue: "polymarket",
          type: "fill" as const,
          contractId: `won-${String(venueTime)}`,
          side,
          quantity: amount * 2,
          price: side === "buy" ? 0.25 : 0.75,
          amount: side === "buy" ? -amount / 2 : amount * 1.5,
          currency: "USD",
          venueTime,
          source: "paper" as const,
          venueRecordId: null,
          reverses: null,
          estimated: false,
          note: "test",
          links: null,
        })),
      );
    /** The drawdown, and the drawdown responses that are on. */
    const status = async (t: number) => {
      const s = await riskStatusAt(db, "paper", t, t);
      return {
        dd: s.drawdown.currentPct,
        on: s.responses.filter((r) => r.because.startsWith("drawdown")).map((r) => r.response),
      };
    };
    const ALL = ["reduce_kelly", "require_investigate", "stop_actionable"];
    const TWO = ["reduce_kelly", "require_investigate"];
    /** paper-a opens with `capital` and has lost 30% of it: every response is on. */
    const restricted = async (capital: number) => {
      await open("paper-a", String(capital), T);
      await lose("paper-a", capital * 0.3, T + MIN);
      assert.deepEqual(await status(T + 2 * MIN), { dd: 0.3, on: ALL });
    };

    /** The account buys contracts of the seeded market at 0.50, at one moment. */
    const holds = (accountId: string, quantity: number, venueTime: number, price = 0.5) =>
      appendEvents(db, vault, [
        {
          accountId,
          venue: "polymarket",
          type: "fill",
          contractId: CID,
          side: "buy",
          quantity,
          price,
          amount: -quantity * price,
          currency: "USD",
          venueTime,
          source: "paper",
          venueRecordId: null,
          reverses: null,
          estimated: false,
          note: "test",
          links: null,
        },
      ]);
    /** The price it could be sold at from t. */
    const priced = async (t: number, bid: string) => {
      await book(db, t, [[bid, "90000"]], [["0.99", "90000"]]);
      await heartbeat(db, t);
    };
    /** Nobody buys any more; it is still offered at `ask`. */
    const unsold = async (t: number, ask: string | null) => {
      await book(db, t, [], ask === null ? [] : [[ask, "90000"]]);
      await heartbeat(db, t);
    };

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
    });
    beforeEach(async () => {
      await db.execute(WIPE);
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    for (const [name, step] of [
      ["on later days", DAY],
      ["all on one day", MIN],
    ] as const)
      void it(`50,000 to 1,000 to 50,000 with a 380 dollar win between recovers 380 of 15,000 (${name})`, async () => {
        await restricted(50_000);
        const t = T + 3 * MIN;
        await reset("paper-a", "paper-a2", "1000", t + step);
        assert.deepEqual(await status(t + step + MIN / 2), { dd: 0.3, on: ALL });
        await win("paper-a2", 380, t + 2 * step);
        const won = await status(t + 2 * step + MIN / 2);
        near(won.dd, 0.3 - (0.3 * 380) / 15_000, "after the win");
        await reset("paper-a2", "paper-a3", "50000", t + 3 * step);
        const back = await status(t + 3 * step + MIN / 2);
        assert.deepEqual(back, { dd: won.dd, on: TWO });
      });

    void it("resets in a row, to any size and on any day, change nothing", async () => {
      await restricted(10_000);
      let last = "paper-a";
      let t = T + 3 * MIN;
      for (const [k, size] of ["1000", "90000", "10", "10000"].entries()) {
        const next = `paper-r${String(k)}`;
        await reset(last, next, size, t);
        assert.deepEqual(await status(t), { dd: 0.3, on: ALL }, `at the reset to ${size}`);
        assert.deepEqual(await status(t + MIN), { dd: 0.3, on: ALL }, `after the one to ${size}`);
        last = next;
        t += k === 0 ? 5 * MIN : DAY;
      }
      assert.deepEqual(await status(t + 7 * DAY), { dd: 0.3, on: ALL });
    });

    void it("another account opened beside it, on the same day or later, changes nothing", async () => {
      await restricted(10_000);
      await open("paper-b", "90000", T + 3 * MIN);
      assert.deepEqual(await status(T + 4 * MIN), { dd: 0.3, on: ALL }, "the same day");
      await open("paper-c", "500", T + DAY);
      assert.deepEqual(await status(T + DAY + MIN), { dd: 0.3, on: ALL }, "a day later");
      await win("paper-c", 500, T + 2 * DAY);
      assert.ok((await status(T + 2 * DAY + MIN)).dd > 0.29, "a small account doubled");
    });

    void it("a deposit into the restricted account, on the same day or later, is no profit", async () => {
      await restricted(10_000);
      await event("paper-a", "deposit", 90_000, T + 3 * MIN);
      assert.deepEqual(await status(T + 4 * MIN), { dd: 0.3, on: ALL }, "the same day");
      await event("paper-a", "deposit", 90_000, T + DAY);
      assert.deepEqual(await status(T + DAY + MIN), { dd: 0.3, on: ALL }, "a day later");
    });

    void it("a small win after money is taken out recovers only what was won", async () => {
      await restricted(10_000);
      await event("paper-a", "withdrawal", -6_900, T + DAY);
      assert.deepEqual(await status(T + DAY + MIN), { dd: 0.3, on: ALL });
      await win("paper-a", 50, T + 2 * DAY);
      near((await status(T + 2 * DAY + MIN)).dd, 0.295);
    });

    void it("a side account's win on the day of a reset does not hide the new account's loss", async () => {
      await open("paper-a", "1000", T);
      await open("paper-b", "1000", T);
      await win("paper-b", 380, T + DAY);
      await reset("paper-a", "paper-a2", "50000", T + DAY + MIN);
      await lose("paper-a2", 15_000, T + DAY + 2 * MIN);
      // 15,000 of the 50,000 and the 1,380 beside it
      near((await status(T + DAY + 3 * MIN)).dd, 15_000 / 51_380);
      await win("paper-b", 380, T + DAY + 4 * MIN);
      assert.ok((await status(T + DAY + 5 * MIN)).dd > 0.28);
    });

    void it("winning back what was lost lifts it, in the same account", async () => {
      await restricted(10_000);
      await win("paper-a", 1_500, T + DAY);
      assert.deepEqual(await status(T + DAY + MIN), { dd: 0.15, on: ["reduce_kelly"] });
      await win("paper-a", 1_500, T + 2 * DAY);
      assert.deepEqual(await status(T + 2 * DAY + MIN), { dd: 0, on: [] });
    });

    void it("winning it back lifts it after a reset to a smaller account too", async () => {
      await restricted(10_000);
      await reset("paper-a", "paper-a2", "1000", T + DAY);
      await win("paper-a2", 2_900, T + 2 * DAY);
      near((await status(T + 2 * DAY + MIN)).dd, 0.01);
      await win("paper-a2", 100, T + 3 * DAY);
      assert.deepEqual(await status(T + 3 * DAY + MIN), { dd: 0, on: [] });
    });

    void it("after a reset to a larger account, by the same percentage of that account", async () => {
      await restricted(10_000);
      await reset("paper-a", "paper-a2", "20000", T + DAY);
      await win("paper-a2", 3_000, T + 2 * DAY);
      near((await status(T + 2 * DAY + MIN)).dd, 1 - 0.7 * 1.15, "15% of 20,000");
      // 1 ÷ 0.7 − 1 of 20,000 in all
      await win("paper-a2", 5_572, T + 3 * DAY);
      assert.deepEqual(await status(T + 3 * DAY + MIN), { dd: 0, on: [] });
    });

    /** 10,000 with 5,000 contracts at 0.50; `then` runs just after. The drawdown at each later price. */
    const swings = async (prices: string[], then: (t: number) => Promise<unknown>) => {
      await db.execute(WIPE);
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.50");
      await holds("paper-a", 5000, T + 2 * MIN);
      await then(T + 3 * MIN);
      const out: number[] = [];
      for (const [k, bid] of prices.entries()) {
        const t = T + (k + 1) * DAY;
        await priced(t, bid);
        out.push((await status(t + 1000)).dd);
      }
      return out;
    };
    void it("a position held through a reset reads the same as with no reset, whatever the new size", async () => {
      const prices = ["0.40", "0.50", "0.40", "0.50", "0.10", "0.30", "0.50"];
      const plain = await swings(prices, () => Promise.resolve());
      assert.ok(plain[4] > 0.2 && plain[6] < 0.02, JSON.stringify(plain));
      for (const size of ["1000", "10000", "50000"]) {
        const after = await swings(prices, (t) => reset("paper-a", "paper-a2", size, t));
        for (const [k, x] of after.entries())
          near(x, plain[k], `reset to ${size}, day ${String(k + 1)}`);
      }
    });

    void it("two accounts' swings that cancel out leave nothing behind, in any order", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.50");
      await holds("paper-a", 5000, T + 2 * MIN);
      const start = (await status(T + 3 * MIN)).dd;
      await reset("paper-a", "paper-a2", "50000", T + 4 * MIN);
      let t = T + DAY;
      for (let k = 0; k < 4; k++) {
        await priced(t, "0.30");
        await lose("paper-a2", 2_000, t + DAY);
        await priced(t + 2 * DAY, "0.50");
        await win("paper-a2", 2_000, t + 3 * DAY);
        t += 4 * DAY;
      }
      near((await status(t)).dd, start, "after four rounds");
    });

    void it("resizing another account between a fall and the rise after it lifts nothing", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "50000", T);
      await priced(T + MIN, "0.50");
      await lose("paper-a", 15_000, T + 2 * MIN);
      await holds("paper-a", 40_000, T + 3 * MIN);
      await open("paper-b", "1000000", T + 4 * MIN);
      const start = await status(T + 5 * MIN);
      assert.ok(start.dd > 0.3 && start.on.length === 3, JSON.stringify(start));
      await priced(T + DAY, "0.10");
      assert.ok((await status(T + DAY + MIN)).dd > start.dd);
      await reset("paper-b", "paper-b2", "1", T + 2 * DAY);
      await priced(T + 3 * DAY, "0.50");
      const back = await status(T + 3 * DAY + MIN);
      near(back.dd, start.dd, "after the rise");
      assert.deepEqual(back.on, ALL);
      await reset("paper-b2", "paper-b3", "1000000", T + 4 * DAY);
      assert.deepEqual(await status(T + 4 * DAY + MIN), back);
    });

    void it("a dollar more, or a reset to the same size, does not change what a win recovers", async () => {
      const ways: [string, () => Promise<unknown>][] = [
        ["nothing", () => Promise.resolve()],
        ["a dollar deposited", () => event("paper-a", "deposit", 1, T + 3 * DAY)],
        ["a one dollar account", () => open("paper-b", "1", T + 3 * DAY)],
        ["a reset", () => reset("paper-a", "paper-a2", "4460.01", T + 3 * DAY)],
      ];
      for (const [name, way] of ways) {
        await db.execute(WIPE);
        await open("paper-a", "10000", T);
        await lose("paper-a", 2_410, T + DAY);
        await lose("paper-a", 3_130, T + 2 * DAY);
        await way();
        await win(name === "a reset" ? "paper-a2" : "paper-a", 1_990, T + 4 * DAY);
        near((await status(T + 4 * DAY + MIN)).dd, 0.355, name);
      }
    });

    void it("an archived position's swings beside another strategy's leave nothing behind", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await open("paper-s", "10000", T);
      await priced(T + MIN, "0.50");
      await holds("paper-a", 5000, T + 2 * MIN);
      const start = (await status(T + 3 * MIN)).dd;
      await reset("paper-a", "paper-a2", "10000", T + 4 * MIN);
      let t = T + DAY;
      for (let k = 0; k < 4; k++) {
        await lose("paper-s", 2_000, t);
        await priced(t + DAY, "0.20");
        await win("paper-s", 2_000, t + 2 * DAY);
        await priced(t + 3 * DAY, "0.50");
        t += 4 * DAY;
      }
      near((await status(t)).dd, start, "after four rounds");
    });

    for (const [name, closes] of [
      ["the market closed", true],
      ["it still open", false],
    ] as const)
      void it(`a lost position nobody buys any more is no recovery, with ${name}`, async () => {
        await seedContract(db, T - DAY);
        await open("paper-a", "10000", T);
        await priced(T + MIN, "0.50");
        await holds("paper-a", 6000, T + 2 * MIN);
        await priced(T + 10 * MIN, "0.01");
        const fallen = await status(T + 11 * MIN);
        await unsold(T + 12 * MIN, "0.02");
        if (closes) await market(db, T + 13 * MIN, "closed");
        assert.deepEqual(await status(T + 14 * MIN), fallen);
        await open("paper-b", "90000", T + 20 * MIN);
        await market(db, T + 21 * MIN, "closed");
        await settle(db, T + 22 * MIN, "0");
        await runPaperEngine(db, vault, "live_paper", T + 23 * MIN);
        const paid = await status(T + 24 * MIN);
        assert.ok(paid.dd > 0.29 && paid.on.length >= 2, JSON.stringify(paid));
      });

    void it("with no buyers it is worth no more than it is offered at, and a winner keeps its last value", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.50");
      await holds("paper-a", 6000, T + 2 * MIN);
      const start = await status(T + 3 * MIN);
      await unsold(T + 4 * MIN, "0.99");
      assert.deepEqual(await status(T + 5 * MIN), start);
      await unsold(T + 6 * MIN, "0.02");
      near((await status(T + 7 * MIN)).dd, 0.288, "6,000 at 0.02 of the 3,000 paid");
    });

    /** The market closes, money comes in and the position is paid nothing. */
    const paidNothing = async (t: number) => {
      await market(db, t, "closed");
      const closed = await status(t + MIN / 2);
      await open("paper-b", "90000", t + MIN);
      await settle(db, t + 2 * MIN, "0");
      await runPaperEngine(db, vault, "live_paper", t + 3 * MIN);
      return { closed, paid: await status(t + 4 * MIN) };
    };
    void it("a book that empties does not bring back a price from before the position was bought", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.60");
      await lose("paper-a", 3_000, T + 2 * MIN);
      await unsold(T + 3 * MIN, "0.10");
      await holds("paper-a", 5000, T + 4 * MIN, 0.1);
      assert.deepEqual(await status(T + 5 * MIN), { dd: 0.3, on: ALL });
      await unsold(T + 6 * MIN, null);
      assert.deepEqual(await status(T + 7 * MIN), { dd: 0.3, on: ALL });
      const { closed, paid } = await paidNothing(T + 8 * MIN);
      assert.deepEqual(closed, { dd: 0.3, on: ALL });
      assert.ok(paid.dd >= 0.3, JSON.stringify(paid));
    });
    void it("nor one from before it was last offered for less", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.50");
      await holds("paper-a", 6000, T + 2 * MIN);
      await priced(T + 3 * MIN, "0.45");
      await unsold(T + 4 * MIN, "0.02");
      const fallen = await status(T + 5 * MIN);
      near(fallen.dd, 0.288);
      await unsold(T + 6 * MIN, null);
      assert.deepEqual(await status(T + 7 * MIN), fallen);
      // one more contract, bought dear, does not either
      await holds("paper-a", 1, T + 8 * MIN);
      near((await status(T + 9 * MIN)).dd, 0.288);
      const { closed, paid } = await paidNothing(T + 10 * MIN);
      near(closed.dd, 0.288);
      assert.ok(paid.dd > 0.288, JSON.stringify(paid));
    });
    void it("a small buy after the last bid leaves what was held before at its last value", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.09");
      await holds("paper-a", 10_000, T + 2 * MIN, 0.1);
      await priced(T + 3 * MIN, "0.60");
      assert.deepEqual(await status(T + 4 * MIN), { dd: 0, on: [] });
      // the next day, one contract dearer than the last bid
      const t = T + DAY;
      await priced(t, "0.60");
      await holds("paper-a", 1, t + MIN, 0.61);
      await unsold(t + 2 * MIN, "0.62");
      const { dd, on } = await status(t + 3 * MIN);
      assert.ok(dd < 0.001 && on.length === 0, JSON.stringify({ dd, on }));
      await market(db, t + 4 * MIN, "closed");
      assert.deepEqual(await status(t + 5 * MIN), { dd, on });
    });
    void it("a contract held since before does not bring the old price back for what is bought later", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.60");
      await holds("paper-a", 1, T + 2 * MIN, 0.6);
      await lose("paper-a", 3_000, T + 3 * MIN);
      await unsold(T + 4 * MIN, null);
      await holds("paper-a", 5000, T + 5 * MIN, 0.1);
      near((await status(T + 6 * MIN)).dd, 0.3);
    });
    void it("a day of books with offers and no bids is read whole", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.50");
      await holds("paper-a", 6000, T + 2 * MIN);
      const asks = Array.from({ length: 999 }, (_, k): [string, string] => [
        String((k + 1) / 1000),
        "10",
      ]);
      for (let k = 0; k < 160; k++)
        await book(db, T + 3 * MIN + k * 1000, [], k === 80 ? asks : asks.slice(19));
      await heartbeat(db, T + 6 * MIN);
      // offered once at 0.001
      near((await status(T + 6 * MIN)).dd, 0.2994);
    });
    void it("bought where the last bid was low, it is not worth its cost once the book empties", async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.01");
      await holds("paper-a", 6000, T + 2 * MIN);
      const fallen = await status(T + 3 * MIN);
      assert.ok(fallen.dd > 0.29);
      await unsold(T + 4 * MIN, null);
      assert.deepEqual(await status(T + 5 * MIN), fallen);
    });

    /** 10,000 holds 6,000 contracts at 0.50; they fall to 0.01 and the market closes, unpaid. */
    const lostButUnpaid = async () => {
      await seedContract(db, T - DAY);
      await open("paper-a", "10000", T);
      await priced(T + MIN, "0.50");
      await holds("paper-a", 6000, T + 2 * MIN);
      await priced(T + 10 * MIN, "0.01");
      const fallen = await status(T + 11 * MIN);
      assert.ok(fallen.dd > 0.29, String(fallen.dd));
      await market(db, T + 12 * MIN, "closed");
      return fallen;
    };
    void it("a market that closes is no recovery: the position keeps its last value until it is paid", async () => {
      assert.deepEqual(await lostButUnpaid(), await status(T + 13 * MIN));
      assert.ok((await status(T + 2 * DAY)).dd > 0.29);
    });
    for (const [name, at] of [
      ["the same day", T + 20 * MIN],
      ["a day later", T + DAY],
    ] as const)
      void it(`money added while a lost position waits to be paid does not dilute it (${name})`, async () => {
        await lostButUnpaid();
        await open("paper-b", "90000", at);
        assert.ok((await status(at + MIN)).dd > 0.29);
        await settle(db, at + 2 * MIN, "0");
        await runPaperEngine(db, vault, "live_paper", at + 3 * MIN);
        const paid = await status(at + 4 * MIN);
        assert.ok(paid.dd > 0.29 && paid.on.length >= 2, JSON.stringify(paid));
      });

    void it("a small account's own loss is on its own money, and winning it back undoes just that", async () => {
      await restricted(10_000);
      await reset("paper-a", "paper-a2", "1000", T + DAY);
      await lose("paper-a2", 100, T + 2 * DAY);
      near((await status(T + 2 * DAY + MIN)).dd, 1 - 0.7 * 0.9);
      await win("paper-a2", 100, T + 3 * DAY);
      near((await status(T + 3 * DAY + MIN)).dd, 0.3);
    });
  },
);
