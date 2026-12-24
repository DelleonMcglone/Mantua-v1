import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import pg from "pg";

/**
 * The cap against a real Postgres: what the ledger can hold, what the check
 * does with it, and whether concurrent reservations can pass a cap together.
 * Needs a migrated throwaway database (VENUE_TEST_DATABASE_URL); CI has none,
 * so this file is local evidence and is skipped there.
 */
const url = process.env.VENUE_TEST_DATABASE_URL;
const skip = !url && "VENUE_TEST_DATABASE_URL not set";

if (url) {
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = url;
  process.env.DATABASE_POOL_MAX = "30";
  process.env.PRIVY_APP_ID ??= "test-stub";
  process.env.PRIVY_APP_SECRET ??= "test-stub";
}

const wallet = () => `0x${randomBytes(20).toString("hex")}`;
const today = () => new Date().toISOString().slice(0, 10);

void describe("spending cap against Postgres", { skip }, () => {
  const admin = new pg.Client({ connectionString: url });
  const used: string[] = [];
  const users: string[] = [];
  let connected = false;
  const sql = async (text: string, params: unknown[] = []) => {
    if (!connected) {
      await admin.connect();
      connected = true;
    }
    return admin.query(text, params);
  };
  const fresh = () => {
    const w = wallet();
    used.push(w);
    return w;
  };
  const stored = async (w: string): Promise<string | null> =>
    (
      (await sql("select spent_usd::text as v from daily_wallet_spend where wallet_address = $1", [
        w,
      ])) as { rows: { v: string }[] }
    ).rows[0]?.v ?? null;
  const lib = () => import("./spending-cap.ts");
  const UNAVAILABLE = (e: Error & { code?: string; details?: { reason?: string } }) =>
    e.code === "spending_cap_exceeded" && e.details?.reason === "cap_unavailable";

  after(async () => {
    if (!connected) return;
    await sql("delete from daily_wallet_spend where wallet_address = any($1)", [used]);
    await sql("delete from users where id = any($1::uuid[])", [users]);
    await admin.end();
    const { db } = await import("../db/client.ts");
    await (db as unknown as { $client: { end: () => Promise<void> } }).$client.end();
  });

  void it("refuses every spend when today's recorded spend is NaN", async () => {
    const { checkSpendingCap, getDailySpend } = await lib();
    const w = fresh();
    await sql(
      "insert into daily_wallet_spend(wallet_address, spend_date, spent_usd) values ($1, $2, 'NaN')",
      [w, today()],
    );
    assert.ok(Number.isNaN(await getDailySpend(w)));
    for (const usd of [0, 1, 499, 50_000])
      await assert.rejects(checkSpendingCap(w, usd), UNAVAILABLE);
  });

  void it("refuses every spend when the wallet's configured cap is NaN", async () => {
    const { checkSpendingCap, getDailyCap } = await lib();
    const w = fresh();
    const userId = randomUUID();
    users.push(userId);
    await sql("insert into users(id, privy_user_id) values ($1, $2)", [userId, `test:${userId}`]);
    await sql(
      "insert into agent_wallets(user_id, circle_wallet_id, address, daily_cap_usd) values ($1, $2, $3, 'NaN')",
      [userId, `test-${userId}`, w],
    );
    assert.ok(Number.isNaN(await getDailyCap(w)));
    for (const usd of [0, 1, 100]) await assert.rejects(checkSpendingCap(w, usd), UNAVAILABLE);
  });

  void it("refuses a shared cap when one of the user's wallets has a NaN or negative spend", async () => {
    const { checkSpendingCap, reserveSpending } = await lib();
    for (const bad of ["NaN", "-10"]) {
      const userId = randomUUID();
      users.push(userId);
      await sql("insert into users(id, privy_user_id) values ($1, $2)", [userId, `test:${userId}`]);
      const a = fresh();
      const b = fresh();
      await sql(
        "insert into agent_wallets(user_id, circle_wallet_id, address, daily_cap_usd, blockchain) values ($1, $2, $3, 500, 'ARC'), ($1, $4, $5, 500, 'ARC-TESTNET')",
        [userId, `test-a-${userId}`, a, `test-b-${userId}`, b],
      );
      await sql(
        "insert into daily_wallet_spend(wallet_address, spend_date, spent_usd) values ($1, $2, $3)",
        [b, today(), bad],
      );
      await assert.rejects(checkSpendingCap(a, 1), UNAVAILABLE, bad);
      await assert.rejects(reserveSpending(a, 1), UNAVAILABLE, bad);
      assert.equal(await stored(a), null, "nothing was reserved");
    }
  });

  void it("never writes an invalid amount to the ledger", async () => {
    const { recordSpending, reverseSpending } = await lib();
    const w = fresh();
    for (const bad of [NaN, Infinity, -Infinity, -1]) {
      await assert.rejects(recordSpending(w, bad), /finite non-negative/);
    }
    assert.equal(await stored(w), null, "no row was created");
    await recordSpending(w, 40);
    for (const bad of [NaN, Infinity, -Infinity, -1]) {
      await assert.rejects(recordSpending(w, bad), /finite non-negative/);
      await assert.rejects(reverseSpending(w, bad, today()), /finite non-negative/);
    }
    assert.equal(await stored(w), "40.00", "the recorded spend is unchanged");
  });

  void it("a refund lowers only the day it names, and never creates a row (SC-4)", async () => {
    const { recordSpending, reverseSpending } = await lib();
    const w = fresh();
    assert.equal(await recordSpending(w, 40), today());
    await reverseSpending(w, 40, "2020-01-01");
    assert.equal(await stored(w), "40.00", "another day's refund leaves today alone");
    for (const bad of ["", "today", "2026-02-30", "0000-01-01", "2026-1-1", undefined, null]) {
      await assert.rejects(reverseSpending(w, 1, bad as string), /not a date/);
    }
    assert.equal(await stored(w), "40.00");
    const other = fresh();
    await reverseSpending(other, 5, today());
    assert.equal(await stored(other), null, "no row was created");
  });

  void it("gives valid amounts the same ledger and the same verdicts as before", async () => {
    const { checkSpendingCap, recordSpending, reverseSpending, getDailySpend, getDailyCap } =
      await lib();
    const w = fresh();
    assert.equal(await getDailyCap(w), 500);
    assert.equal(await getDailySpend(w), 0);
    await checkSpendingCap(w, 500);
    await assert.rejects(checkSpendingCap(w, 500.01), /Daily cap \$500 would be exceeded/);
    await assert.rejects(checkSpendingCap(w, 50_000.01), /absolute ceiling/);
    await recordSpending(w, 10.25);
    await recordSpending(w, 5);
    assert.equal(await stored(w), "15.25");
    await checkSpendingCap(w, 484.75);
    await assert.rejects(checkSpendingCap(w, 484.76), /\$15\.25 already spent today/);
    await reverseSpending(w, 5, today());
    assert.equal(await stored(w), "10.25");
    await reverseSpending(w, 100, today());
    assert.equal(await stored(w), "0.00", "a reversal floors at zero");
    await recordSpending(w, 0);
    assert.equal(await stored(w), "0.00");
  });

  void it("lets concurrent reservations through only up to the cap", async () => {
    const { reserveSpending, getDailySpend } = await lib();
    for (const [each, expected] of [
      [100, 5],
      [60, 8],
      [500, 1],
      [501, 0],
    ] as const) {
      const w = fresh();
      const results = await Promise.allSettled(
        Array.from({ length: 12 }, () => reserveSpending(w, each)),
      );
      const passed = results.filter((r) => r.status === "fulfilled").length;
      assert.equal(passed, expected, `$${String(each)} x 12`);
      assert.equal(await getDailySpend(w), passed * each);
      for (const r of results) {
        if (r.status === "rejected") {
          assert.match((r.reason as Error).message, /would be exceeded/);
        }
      }
    }
  });

  void it("shares one cap across a user's wallets when they reserve together", async () => {
    const { reserveSpending, getDailySpend } = await lib();
    const userId = randomUUID();
    users.push(userId);
    await sql("insert into users(id, privy_user_id) values ($1, $2)", [userId, `test:${userId}`]);
    const a = fresh();
    const b = fresh();
    await sql(
      "insert into agent_wallets(user_id, circle_wallet_id, address, daily_cap_usd, blockchain) values ($1, $2, $3, 100, 'ARC'), ($1, $4, $5, 100, 'ARC-TESTNET')",
      [userId, `test-a-${userId}`, a, `test-b-${userId}`, b],
    );
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) => reserveSpending(i % 2 ? a : b, 30)),
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
    assert.equal((await getDailySpend(a)) + (await getDailySpend(b)), 90);
  });
});
