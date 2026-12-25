/**
 * The loss limits of the day, the NFL week and the season are on for paper
 * accounts opened after the period began, and a new account or a reset does
 * not make an earlier loss a smaller share. Through the real path: ledger,
 * P&L, risk status and the pre-trade checks.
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
import { book, CID, heartbeat, seedContract, WIPE } from "./paper-db-fake.ts";
import { placeOrder } from "./place.ts";
import { confirmedPreview } from "./preview-fixture.ts";
import type { OrderRequest } from "./types.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 27).toString("base64"));
/** A Sunday: its NFL week began on Tuesday the 24th at 08:00, its season on 1 March. */
const T = Date.parse("2026-11-29T15:00:00Z");
const DAY = 86_400_000;

void describe(
  "loss limits for accounts opened during the period",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const account = (id: string, at: number, capital = "10000") =>
      createPaperAccount(db, vault, {
        id,
        mode: "live_paper",
        strategy: id,
        capital: micro(capital),
        venue: "polymarket",
        at,
      });
    const reset = (oldId: string, newId: string, at: number, capital: string) =>
      resetPaperAccount(db, vault, oldId, { newId, at, note: "test", capital: micro(capital) });
    const event = (accountId: string, type: "fee" | "deposit", amount: number, at: number) =>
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
          venueTime: at,
          source: "paper",
          venueRecordId: null,
          reverses: null,
          estimated: false,
          note: "test",
          links: null,
        },
      ]);
    const lose = (accountId: string, amount: number, at: number) =>
      event(accountId, "fee", -amount, at);
    /** The day, week and season limits: [dollars allowed, status]. */
    const limits = async (t: number) => {
      const s = await riskStatusAt(db, "paper", t, t);
      return ["daily", "NFL-week", "season"].map((n) => {
        const l = s.limits.find((x) => x.limit === `${n} loss limit`);
        return [l?.limitUsd, l?.status];
      });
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

    void it("an account opened today has all three limits, on the money it opened with", async () => {
      await account("paper-a", T - 5000);
      assert.deepEqual(await limits(T), [
        [300, "ok"],
        [600, "ok"],
        [1500, "ok"],
      ]);
      await lose("paper-a", 700, T);
      assert.deepEqual(await limits(T + 1000), [
        [300, "breached"],
        [600, "breached"],
        [1500, "ok"],
      ]);
    });

    void it("a buy is refused once an account opened today has lost more than the day allows", async () => {
      await seedContract(db, T - DAY);
      await heartbeat(db, T - 1000);
      await book(db, T - 1000, [["0.49", "5000"]], [["0.50", "5000"]]);
      await account("paper-a", T - 5000);
      const buy = async (t: number) => {
        const o: OrderRequest = {
          accountId: "paper-a",
          contractId: CID,
          side: "buy",
          kind: "limit",
          quantity: micro("100"),
          limitPrice: micro("0.35"),
          tif: "GTC",
          expiresAt: null,
          links: null,
          previewId: null,
        };
        const previewId = await confirmedPreview(db, o, t);
        return placeOrder(db, { ...o, previewId }, t, "live_paper");
      };
      assert.equal((await buy(T)).state, "accepted");
      await lose("paper-a", 400, T + 500);
      const p = await buy(T + 1000);
      assert.equal(p.state, "rejected");
      assert.match(p.reasons.join("; "), /the daily loss limit is breached/);
    });

    void it("opened mid-week: the week's and the season's losses are limited after the first day", async () => {
      await account("paper-a", T - 2 * DAY);
      await lose("paper-a", 1600, T - DAY);
      assert.deepEqual(await limits(T), [
        [252, "ok"],
        [600, "breached"],
        [1500, "breached"],
      ]);
    });

    void it("accounts opened together before any trade all count", async () => {
      await account("paper-a", T - 5000);
      await account("paper-b", T - 4000);
      await lose("paper-a", 400, T);
      assert.deepEqual((await limits(T + 1000))[0], [600, "ok"]);
    });

    void it("money added after the first loss does not raise the limits: an account, a deposit or a reset", async () => {
      await account("paper-a", T - 5000);
      await lose("paper-a", 400, T);
      await account("paper-b", T + 1000, "50000");
      assert.deepEqual((await limits(T + 2000))[0], [300, "breached"]);
      await event("paper-a", "deposit", 50_000, T + 3000);
      assert.deepEqual((await limits(T + 4000))[0], [300, "breached"]);
      await reset("paper-a", "paper-a2", T + 5000, "50000");
      assert.deepEqual((await limits(T + 6000))[0], [300, "breached"]);
    });

    void it("nor does money added in the same millisecond as the loss", async () => {
      await account("paper-a", T - 5000);
      await lose("paper-a", 400, T);
      await reset("paper-a", "paper-a2", T, "50000");
      await account("paper-b", T, "50000");
      assert.deepEqual((await limits(T + 1000))[0], [300, "breached"]);
    });

    void it("an account reset before any trade counts once, at its new size", async () => {
      await account("paper-a", T - 5000);
      await reset("paper-a", "paper-a2", T - 3000, "5000");
      await lose("paper-a2", 200, T);
      assert.deepEqual((await limits(T + 1000))[0], [150, "breached"]);
    });

    void it("with money at the period's start, the limits stay on that money", async () => {
      await account("paper-a", T - DAY);
      await account("paper-b", T - 5000);
      await lose("paper-b", 400, T);
      assert.deepEqual((await limits(T + 1000))[0], [300, "breached"]);
    });
  },
);
