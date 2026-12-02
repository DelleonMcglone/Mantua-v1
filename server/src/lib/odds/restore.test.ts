import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { batches, RESTORE_TABLES, restoreDump, restoreTable } from "./restore.ts";

async function* lines(xs: string[]) {
  for (const x of xs) yield await Promise.resolve(x);
}
const collect = async <T>(g: AsyncIterable<T>) => {
  const out: T[] = [];
  for await (const x of g) out.push(x);
  return out;
};

void describe("restore batches (Task 001 follow-up)", () => {
  void it("groups lines into JSON arrays of the batch size; blank lines are ignored", async () => {
    const b = await collect(batches(lines(['{"a":1}', "", '{"a":2}', '{"a":3}']), 2));
    assert.deepEqual(b, [
      { json: '[{"a":1},{"a":2}]', rows: 2 },
      { json: '[{"a":3}]', rows: 1 },
    ]);
  });
  void it("a corrupt line fails before it is written", async () => {
    await assert.rejects(collect(batches(lines(['{"a":1}', '{"a":']), 2)));
  });
});

/** Against a real Postgres with migration 0039: runs only when VENUE_TEST_DATABASE_URL is set. */
const url = process.env["VENUE_TEST_DATABASE_URL"];
const game = (id: string) =>
  JSON.stringify({
    game_id: id,
    season: 1999,
    week: 1,
    season_type: "REG",
    home_team_key: "nfl:AAA",
    away_team_key: "nfl:BBB",
    kickoff_at: "1999-09-12T17:00:00+00:00",
    neutral_site: false,
    espn_event_id: null,
    home_score: 21,
    away_score: 17,
    updated_at: "1999-09-13T00:00:00+00:00",
  });

void describe(
  "restoreTable against Postgres",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const n = async () => {
      const r = await db.execute(
        sql`select count(*)::int as n from canonical_games where season = 1999`,
      );
      return (r.rows[0] as { n: number }).n;
    };
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(sql`delete from canonical_games where season = 1999`);
    });
    after(async () => {
      await db.execute(sql`delete from canonical_games where season = 1999`);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });
    void it("a dry run reports what it would insert and keeps nothing", async () => {
      const r = await restoreTable(
        db,
        "canonical_games",
        () => lines([game("1999_01_A"), game("1999_01_B")]),
        true,
      );
      assert.deepEqual([r.read, r.inserted, r.skipped, r.after - r.before], [2, 2, 0, 2]);
      assert.equal(await n(), 0);
    });
    void it("a real run inserts; running it again skips every row (resumable)", async () => {
      const first = await restoreTable(
        db,
        "canonical_games",
        () => lines([game("1999_01_A"), game("1999_01_B")]),
        false,
      );
      const again = await restoreTable(
        db,
        "canonical_games",
        () => lines([game("1999_01_A"), game("1999_01_B"), game("1999_01_C")]),
        false,
      );
      assert.deepEqual([first.inserted, again.inserted, again.skipped], [2, 1, 2]);
      assert.equal(await n(), 3);
    });
    void it("restoreDump reads small gzipped files to the end (a reader opened early would hang)", async () => {
      const dir = mkdtempSync(join(tmpdir(), "odds-restore-"));
      for (const t of RESTORE_TABLES)
        writeFileSync(
          join(dir, `${t}.ndjson.gz`),
          gzipSync(t === "canonical_games" ? `${game("1999_02_A")}\n${game("1999_02_B")}\n` : ""),
        );
      const r = await restoreDump(db, dir, true);
      assert.deepEqual(
        r.map((t) => [t.table, t.read, t.inserted]),
        RESTORE_TABLES.map((t) => [
          t,
          t === "canonical_games" ? 2 : 0,
          t === "canonical_games" ? 2 : 0,
        ]),
      );
    });
  },
);
