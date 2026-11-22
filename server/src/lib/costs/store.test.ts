import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { feeScheduleHook } from "./feed-hook.ts";
import { feeScheduleAlerts } from "./monitor.ts";
import { scheduleAt } from "./schedule.ts";
import {
  acknowledgeFeeVersion,
  costModelFromDb,
  feeVersionsAwaitingReview,
  versionsOf,
} from "./store.ts";

/** Against a real Postgres with migration 0044: runs only when VENUE_TEST_DATABASE_URL is set. */
const url = process.env["VENUE_TEST_DATABASE_URL"];
const T = Date.parse("2026-12-05T00:00:00Z");
const contract = (rate: number) =>
  ({
    publishedFees: {
      feeType: "sports_fees_v3",
      enabled: true,
      rate,
      exponent: 1,
      takerOnly: true,
      rebateRate: 0.15,
    },
  }) as never;

void describe(
  "fee schedule versions in Postgres (Task 016)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(sql`TRUNCATE fee_schedule_versions`);
    });
    after(async () => {
      await db.execute(sql`TRUNCATE fee_schedule_versions`);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });
    void it("an unchanged re-fetch stores nothing; a changed rate stores one version, once", async () => {
      await feeScheduleHook(db, () => T)({ contracts: [contract(0.05)] });
      assert.equal((await versionsOf(db, "polymarket")).length, 2);
      await feeScheduleHook(db, () => T)({ contracts: [contract(0.07)] });
      await feeScheduleHook(db, () => T + 60_000)({ contracts: [contract(0.07)] });
      const all = await versionsOf(db, "polymarket");
      assert.deepEqual(
        all.map((v) => [v.version, v.review]),
        [
          [1, "reviewed"],
          [2, "reviewed"],
          [3, "detected"],
        ],
      );
      assert.equal(scheduleAt(all, T - 1)?.version, 2);
      assert.equal(scheduleAt(all, T)?.feeTypes["sports_fees_v3"]?.takerRate, 0.07);
    });
    void it("the detected version alerts until acknowledged, and the cost model uses it from its time", async () => {
      assert.equal(feeScheduleAlerts(await feeVersionsAwaitingReview(db)).length, 1);
      const model = await costModelFromDb(db);
      assert.equal(model.id, "costs-016/1");
      await acknowledgeFeeVersion(db, "polymarket", 3);
      assert.deepEqual(feeScheduleAlerts(await feeVersionsAwaitingReview(db)), []);
      assert.equal((await versionsOf(db, "polymarket")).length, 3);
    });
  },
);
