/**
 * The guest allowance against a real Postgres, where its locking lives.
 * Needs a migrated throwaway database (VENUE_TEST_DATABASE_URL); CI has
 * none, so this file is local evidence and is skipped there.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { testWipe } from "../test-wipe.ts";
import {
  GLOBAL_DAILY_LIMIT,
  NETWORK_DAILY_ATTEMPTS,
  NETWORK_DAILY_LIMIT,
  type GuestOutcome,
} from "./allowance.ts";
import { holdQuestion, pruneGuestQuestions, remainingQuestions, settleQuestion } from "./meter.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];

void describe(
  "guest questions against Postgres",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url, max: 20 });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
    });
    beforeEach(() => db.execute(testWipe(["guest_questions"])));
    after(async () => {
      await db.execute(testWipe(["guest_questions"]));
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    const who = (n: number, network = `n${String(n)}`) => ({
      guestKey: `g${String(n)}`,
      networkKey: network,
    });
    const ask = async (w: ReturnType<typeof who>, outcome: GuestOutcome) => {
      const held = await holdQuestion(w, db);
      assert.ok("id" in held, `refused: ${JSON.stringify(held)}`);
      await settleQuestion(held.id, outcome, db);
    };

    void it("gives exactly three answers, then refuses", async () => {
      const me = who(1);
      for (const left of [2, 1, 0]) {
        await ask(me, "answered");
        assert.equal(await remainingQuestions(me, db), left);
      }
      assert.deepEqual(await holdQuestion(me, db), { refused: "used_up" });
      assert.ok("id" in (await holdQuestion(who(2), db)), "another browser is unaffected");
    });

    void it("lets exactly three of twenty questions sent at once through", async () => {
      const results = await Promise.all(Array.from({ length: 20 }, () => holdQuestion(who(1), db)));
      assert.equal(results.filter((r) => "id" in r).length, 3);
      assert.ok(results.every((r) => "id" in r || r.refused === "busy"));
    });

    void it("gives a failed question back, and an abandoned one only to the browser", async () => {
      const me = who(1);
      for (let i = 0; i < 5; i++) await ask(me, "failed");
      assert.equal(await remainingQuestions(me, db), 3);
      for (let i = 0; i < NETWORK_DAILY_LIMIT; i++) await ask(me, "abandoned");
      assert.equal(await remainingQuestions(me, db), 3);
      assert.deepEqual(await holdQuestion(me, db), { refused: "network_limit" });
    });

    void it("ends a loop of failed questions", async () => {
      for (let i = 0; i < NETWORK_DAILY_ATTEMPTS; i++) await ask(who(i, "office"), "failed");
      assert.deepEqual(await holdQuestion(who(99, "office"), db), { refused: "network_limit" });
    });

    void it("gives up on a stalled lock and leaves nothing holding it", async () => {
      const stalled = await pool.connect();
      const holders = async () =>
        (
          await pool.query(
            "select 1 from pg_locks where locktype = 'advisory' and objid = 940094 and classid = 0",
          )
        ).rowCount;
      try {
        await stalled.query("begin");
        await stalled.query("select pg_advisory_xact_lock(940094)");
        await assert.rejects(holdQuestion(who(1), db));
        await stalled.query("rollback");
        assert.equal(await holders(), 0);
        assert.ok("id" in (await holdQuestion(who(1), db)));
      } finally {
        stalled.release();
      }
    });

    void it("holds one network to its ceiling when browsers clear their cookie", async () => {
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, n) => holdQuestion(who(n, "office"), db)),
      );
      assert.equal(results.filter((r) => "id" in r).length, NETWORK_DAILY_LIMIT);
    });

    void it("stops every visitor at the overall ceiling", async () => {
      await pool.query(
        `insert into guest_questions (guest_key, network_key, state, settled_at)
         select 'x' || n, 'y' || n, 'answered', now() from generate_series(1, $1::int) n`,
        [GLOBAL_DAILY_LIMIT],
      );
      assert.deepEqual(await holdQuestion(who(1), db), { refused: "global_limit" });
    });

    void it("frees a hold whose request died, and settles a question once", async () => {
      const me = who(1);
      const holds = [];
      for (let i = 0; i < 3; i++) holds.push(await holdQuestion(me, db));
      assert.deepEqual(await holdQuestion(me, db), { refused: "busy" });
      await pool.query("update guest_questions set asked_at = now() - interval '7 minutes'");
      const next = await holdQuestion(me, db);
      assert.ok("id" in next);
      await settleQuestion(next.id, "answered", db);
      await settleQuestion(next.id, "failed", db);
      assert.equal(await remainingQuestions(me, db), 2);
    });

    void it("renews after thirty days, when the daily job deletes the count", async () => {
      const me = who(1);
      for (let i = 0; i < 3; i++) await ask(me, "answered");
      const age = (days: number) =>
        pool.query("update guest_questions set asked_at = now() - make_interval(days => $1)", [
          days,
        ]);
      await age(29);
      assert.equal(await pruneGuestQuestions(db), 0);
      assert.deepEqual(await holdQuestion(me, db), { refused: "used_up" });
      await age(31);
      assert.equal(await remainingQuestions(me, db), 3);
      assert.equal(await pruneGuestQuestions(db), 3);
    });
  },
);
