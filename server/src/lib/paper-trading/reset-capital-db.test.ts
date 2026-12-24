/**
 * Resetting a paper account does not raise the paper exposure limits,
 * through the real path (reset, preview record, pre-trade checks, engine,
 * ledger). Every account opens with 10,000, so the per-position limit is
 * 200 dollars before a reset and after it. Each order rests at 0.35 under a
 * 0.49 / 0.50 book and costs 0.361375 a contract with the taker fee it
 * could still pay.
 */

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { portfolioTool } from "../assistant/tools-portfolio.ts";
import { attributeAt } from "../attribution/attribute-read.ts";
import { getExposure } from "../exposure/get-exposure.ts";
import { getBalances, getPositions } from "../ledger/read.ts";
import { portfolioStateAt } from "../ledger/state-read.ts";
import { appendEvents } from "../ledger/store.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { micro, num } from "../pnl/dec.ts";
import { buildPortfolioView } from "../portfolio-intel/portfolio-view.ts";
import { storedPortfolioAt } from "../portfolio-intel/portfolio-read.ts";
import { renderReport } from "../risk/render.ts";
import { portfolioReport } from "../risk/report-read.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { createPaperAccount, resetPaperAccount } from "./accounts.ts";
import { book, CID, heartbeat, seedContract, settle, trade, WIPE } from "./paper-db-fake.ts";
import { placeOrder } from "./place.ts";
import { confirmedPreview } from "./preview-fixture.ts";
import { runPaperEngine } from "./tick.ts";
import type { OrderRequest } from "./types.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
const T = Date.parse("2026-11-29T15:00:00Z");
const DAY = 86_400_000;
const near = (a: number, b: number, what = "") => {
  assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${String(a)}, not ${String(b)}`);
};

void describe(
  "a paper account reset does not raise the exposure limits",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url, max: 20 });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const buy = async (quantity: string, t: number, accountId: string) => {
      const o: OrderRequest = {
        accountId,
        contractId: CID,
        side: "buy",
        kind: "limit",
        quantity: micro(quantity),
        limitPrice: micro("0.35"),
        tif: "GTC",
        expiresAt: null,
        links: null,
        previewId: null,
      };
      return placeOrder(db, { ...o, previewId: await confirmedPreview(db, o, t) }, t, "live_paper");
    };
    const account = (id: string, at: number) =>
      createPaperAccount(db, vault, {
        id,
        mode: "live_paper",
        strategy: id,
        capital: micro("10000"),
        venue: "polymarket",
        at,
      });
    const reset = (oldId: string, newId: string, at: number, capital = "10000") =>
      resetPaperAccount(db, vault, oldId, { newId, at, note: "test", capital: micro(capital) });
    const lose = (accountId: string, amount: number, venueTime: number) =>
      appendEvents(db, vault, [
        {
          accountId,
          venue: "polymarket",
          type: "fee",
          contractId: null,
          side: null,
          quantity: null,
          price: null,
          amount: -amount,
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
    const drawdown = async (t: number) =>
      (await riskStatusAt(db, "paper", t, t)).drawdown.currentPct;
    const run = (to: number) => runPaperEngine(db, vault, "live_paper", to);
    const state = async (t: number) => {
      const s = await portfolioStateAt(db, "paper", t);
      assert.ok(s.ok, s.ok ? "" : s.reason);
      return s.state;
    };
    /** paper-a buys 400 contracts, filled at 0.35 without a fee: 140 dollars held. */
    const hold = async () => {
      assert.equal((await buy("400", T, "paper-a")).state, "accepted");
      await heartbeat(db, T + 1800);
      await trade(db, T + 3000, "0.34", "1000");
      assert.equal((await run(T + 5000)).fills, 1);
    };

    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
    });
    beforeEach(async () => {
      await db.execute(WIPE);
      await seedContract(db, T - DAY);
      await heartbeat(db, T - 1000);
      await book(db, T - 1000, [["0.49", "5000"]], [["0.50", "5000"]]);
      await account("paper-a", T - 5000);
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("a 380 dollar buy is refused at the 200 limit after a reset, and after another", async () => {
      await reset("paper-a", "paper-a2", T - 500);
      const p = await buy("1050", T, "paper-a2");
      assert.equal(p.state, "rejected");
      assert.match(p.reasons.join("; "), /maximum per position \(.+\): 379\.44 of 200 dollars/);
      near((await state(T)).capitalUsd(), 10_000, "capital");
      near((await state(T)).availableUsd(), 10_000, "available");
      await reset("paper-a2", "paper-a3", T + 1000);
      near((await state(T + 1000)).capitalUsd(), 10_000, "capital after two resets");
      assert.equal((await buy("1050", T + 2000, "paper-a3")).state, "rejected");
      assert.equal((await buy("500", T + 3000, "paper-a3")).state, "accepted");
    });

    void it("an account opened beside another is no reset: both count", async () => {
      await account("paper-b", T - 500);
      near((await state(T)).capitalUsd(), 20_000);
    });

    void it("a time before the reset still reads as it was", async () => {
      await reset("paper-a", "paper-a2", T);
      near((await state(T - 1)).capitalUsd(), 10_000, "before");
      const b = await getBalances(db, "paper", T - 1);
      assert.deepEqual(b.accounts.map((a) => [a.accountId, a.archived]).sort(), [
        ["paper-a", false],
        ["paper-a2", false],
      ]);
      near((await state(T)).capitalUsd(), 10_000, "at the reset");
    });

    void it("the archived account's order counts until the engine cancels it", async () => {
      assert.equal((await buy("400", T, "paper-a")).state, "accepted");
      await reset("paper-a", "paper-a2", T + 1000);
      const s = await state(T + 1500);
      near(s.exposureUsd(), 144.55, "exposure");
      // the order is paid from the archived account's cash, not the new one's
      near(s.availableUsd(), 10_000, "available");
      assert.equal((await buy("400", T + 1500, "paper-a2")).state, "rejected");
      await heartbeat(db, T + 1800);
      await run(T + 5000);
      near((await state(T + 5000)).exposureUsd(), 0, "exposure after the cancel");
      assert.equal((await buy("400", T + 6000, "paper-a2")).state, "accepted");
    });

    void it("the archived account's position counts against the limits, and gives no capital", async () => {
      await hold();
      await reset("paper-a", "paper-a2", T + 6000);
      const s = await state(T + 6000);
      near(
        s.exposureUsd((p) => p.contractId === CID),
        140,
        "exposure",
      );
      near(s.capitalUsd(), 10_000, "capital");
      const p = await buy("400", T + 7000, "paper-a2");
      assert.match(p.reasons.join("; "), /maximum per position \(.+\): 284\.55 of 200 dollars/);
      // paid out into the archived account: idle there, so still no capital
      await heartbeat(db, T + 7500);
      await settle(db, T + 8000, "1");
      await run(T + 9000);
      const after = await state(T + 9000);
      near(after.exposureUsd(), 0, "exposure after settlement");
      near(after.capitalUsd(), 10_000, "capital after settlement");
    });

    void it("exposure, risk status, reports and the assistant measure the same capital", async () => {
      await hold();
      await reset("paper-a", "paper-a2", T + 6000);
      const t = T + 7000;
      const s = await state(t);

      const e = await getExposure(db, "paper", t);
      assert.deepEqual([e.capital.equity, e.capital.cash, e.capital.available], [1e4, 1e4, 1e4]);
      assert.deepEqual([e.capital.inPositionsAtCost, e.capital.inArchivedAccounts], [140, 140]);
      const use = e.limits.use.find((l) => l.limit === "maximum per position");
      assert.deepEqual([use?.limitUsd, use?.usedUsd], [200, 140]);

      const stored = await storedPortfolioAt(db, "paper", t);
      assert.ok(stored.ok);
      assert.deepEqual([stored.value.capitalUsd, stored.value.positions.length], [1e4, 1]);

      const risk = await riskStatusAt(db, "paper", t, t);
      assert.equal(risk.capitalFloor.equity, 1e4);

      const report = await portfolioReport(db, "paper", "daily", t, t);
      assert.match(
        renderReport(report, "test"),
        /Equity 10000; cash 10000 USD; available 10000 USD\./,
      );
      const told = (await portfolioTool.run({}, { db, now: t } as Parameters<
        typeof portfolioTool.run
      >[1])) as { totals: { cashUsd: number } };
      assert.equal(told.totals.cashUsd, 1e4);
      const attributed = await attributeAt(db, "season", "paper", null, t, t);
      assert.equal(attributed.accounts, 2);

      const view = buildPortfolioView({
        accountType: "paper",
        asOf: t,
        balances: (await getBalances(db, "paper", t)).accounts,
        positions: (await getPositions(db, "paper", t)).positions,
        state: s,
        marks: (await portfolioStateAt(db, "paper", t)).marks,
      });
      assert.ok(view.ok);
      assert.deepEqual([view.equityUsd, view.partsSumExactly], [1e4, true]);
      assert.match(view.warnings.join("; "), /1 position\(s\) are held by archived accounts/);
      assert.ok(view.reconciled);
    });

    void it("a loss before the reset stays in the drawdown, and later loss limits use the new capital", async () => {
      await lose("paper-a", 1000, T);
      // lost and reset on one day: the new deposit does not make the loss a smaller share
      await reset("paper-a", "paper-a2", T + 1000);
      const same = await riskStatusAt(db, "paper", T + 2000, T + 2000);
      near(same.drawdown.currentPct, 0.1, "drawdown on the day of the reset");
      const t = T + 2 * DAY;
      const later = await riskStatusAt(db, "paper", t, t);
      near(later.drawdown.currentPct, 0.1, "drawdown two days later");
      const day = later.limits.find((l) => l.limit === "daily loss limit");
      near(day?.limitUsd ?? 0, 300, "3% of 10,000, not of 19,000");
      assert.equal(num(later.drawdownHistory.days.at(-1)?.endEquity ?? 0n), 10_000);
    });

    for (const capital of ["1000", "10000", "50000"])
      void it(`the size of the new account does not change what was lost (reset to ${capital})`, async () => {
        await lose("paper-a", 3000, T);
        await reset("paper-a", "paper-a2", T + 1000, capital);
        near(await drawdown(T + 2000), 0.3, "on the day of the reset");
        near(await drawdown(T + 7 * DAY), 0.3, "a week later");
        // a tenth of the new account's own money
        await lose("paper-a2", Number(capital) / 10, T + 8 * DAY);
        near(await drawdown(T + 9 * DAY), 1 - 0.7 * 0.9, "after a loss in the new account");
      });

    void it("a loss left in the archived account is measured on its own money, whatever the new one holds", async () => {
      await reset("paper-a", "paper-a2", T, "40");
      await lose("paper-a", 100, T + DAY);
      near(await drawdown(T + 2 * DAY), 0.01, "100 of 10,000");
      await lose("paper-a", 99, T + 3 * DAY);
      near(await drawdown(T + 4 * DAY), 0.0199, "and 99 of 9,900");
    });

    void it("a gain left in the archived account does not wipe out the drawdown of a smaller new one", async () => {
      await hold();
      await lose("paper-a", 1200, T + 6000);
      await reset("paper-a", "paper-a2", T + DAY, "1000");
      await heartbeat(db, T + 2 * DAY - 1000);
      await settle(db, T + 2 * DAY, "1");
      await run(T + 2 * DAY + 5000);
      // 400 contracts at 0.35 paid 400: the account ends at 10,000 - 1,200 + 260
      near(
        Math.round((await drawdown(T + 3 * DAY)) * 1000) / 1000,
        0.096,
        "940 of 10,000, the gain counted on both accounts' money",
      );
    });

    void it("a gain in a small archived account does not wipe out a large new account's drawdown", async () => {
      await hold();
      await reset("paper-a", "paper-a2", T + 6000, "50000");
      await lose("paper-a2", 15_000, T + DAY);
      await heartbeat(db, T + 2 * DAY - 1000);
      const before = await drawdown(T + 2 * DAY - 500);
      assert.ok(before > 0.29 && before < 0.31, String(before));
      await settle(db, T + 2 * DAY, "1");
      await run(T + 2 * DAY + 5000);
      // about 200 won on the 45,000 of both accounts is 0.3 of a point; on 10,000 alone it was 1.5
      const after = await drawdown(T + 3 * DAY);
      assert.ok(
        before - after > 0 && before - after < 0.005,
        `${String(before)} to ${String(after)}`,
      );
    });

    void it("beside another account, a reset leaves the drawdown what it was without one", async () => {
      await account("paper-b", T - 5000);
      await lose("paper-a", 1000, T);
      await reset("paper-a", "paper-a2", T + DAY, "9000");
      near(await drawdown(T + 2 * DAY), 0.05, "1,000 of 20,000");
      await lose("paper-a", 950, T + 3 * DAY);
      near(await drawdown(T + 4 * DAY), 1 - 0.95 * 0.95, "950 of 19,000");
    });
  },
);
