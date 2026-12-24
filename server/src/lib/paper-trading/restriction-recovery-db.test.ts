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
import { WIPE } from "./paper-db-fake.ts";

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
