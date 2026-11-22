import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { input, RETRIEVED } from "./extract-fake.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";
import { nextVersion } from "./versioning.ts";
import { openSettlementFlags, readSettlementHistory, saveSettlement } from "./settlement-store.ts";
import {
  acknowledgeSpecVersion,
  getSpec,
  latestSpecVersions,
  saveSpecVersion,
  specsAwaitingReview,
} from "./store.ts";

/**
 * Integration test against a real Postgres with migration 0043: runs only
 * when VENUE_TEST_DATABASE_URL is set. Touches only the Task 013 tables.
 */
const url = process.env["VENUE_TEST_DATABASE_URL"];
const spec = extractPolymarketSpec(input("moneyline", "Bills"));
const id = spec.identity.contractId;
const row = (version: number, validFrom: number, reviewStatus: "initial" | "changed_review") => ({
  contractId: id,
  version,
  validFrom,
  rawHash: `h${String(version)}`,
  spec,
  complete: false,
  missing: ["edge.forfeit"],
  diff: null,
  reviewStatus,
});

void describe(
  "contract spec store against Postgres (Task 013)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(sql`TRUNCATE contract_spec_versions, contract_settlements`);
      await saveSpecVersion(db, "polymarket", row(1, RETRIEVED, "initial"));
      await saveSpecVersion(db, "polymarket", row(2, RETRIEVED + 60_000, "changed_review"));
    });
    after(async () => {
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });
    void it("get_spec returns the version in force at as_of, never a later one", async () => {
      assert.equal(await getSpec(db, id, RETRIEVED - 1), null);
      assert.equal((await getSpec(db, id, RETRIEVED + 59_999))?.version, 1);
      assert.equal((await getSpec(db, id, RETRIEVED + 60_000))?.version, 2);
      assert.equal((await latestSpecVersions(db, "polymarket", [id])).get(id)?.version, 2);
    });
    void it("a spec read back from Postgres equals the spec it was saved from: re-syncing creates no new version", async () => {
      const stored = (await latestSpecVersions(db, "polymarket", [id])).get(id);
      assert.ok(stored);
      // jsonb does not keep key order, so the comparison must not depend on it
      assert.notEqual(JSON.stringify(stored.spec), JSON.stringify(spec));
      assert.deepEqual(nextVersion(stored, spec), { action: "none" });
    });
    void it("a changed version awaits review until acknowledged", async () => {
      assert.deepEqual(
        (await specsAwaitingReview(db)).map((r) => r.version),
        [2],
      );
      await acknowledgeSpecVersion(db, id, 2);
      assert.deepEqual(await specsAwaitingReview(db), []);
    });
    void it("settlements: stored, flagged ones listed, history per venue", async () => {
      const base = {
        canonicalGameId: "g",
        settledAt: RETRIEVED,
        predictedReason: "team won",
        judgedForTime: false,
        statuses: [],
        specVersion: 1,
        delayHours: 4,
      };
      await saveSettlement(
        db,
        "polymarket",
        { ...base, contractId: "a", actualPayout: 1, predictedPayout: 1, flags: [] },
        RETRIEVED,
      );
      await saveSettlement(
        db,
        "polymarket",
        {
          ...base,
          contractId: "b",
          actualPayout: 0.5,
          predictedPayout: 1,
          flags: ["mismatch", "equal_split"],
          delayHours: 6,
        },
        RETRIEVED,
      );
      assert.deepEqual(
        (await openSettlementFlags(db)).map((f) => f.contractId),
        ["b"],
      );
      assert.deepEqual(await readSettlementHistory(db), [
        {
          venue: "polymarket",
          settled: 2,
          judgedForTime: 0,
          onTimeRate: null,
          mismatches: 1,
          equalSplits: 1,
          disputes: 0,
          avgDelayHours: 5,
        },
      ]);
    });
  },
);
