import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import * as schema from "../../db/schema/index.ts";
import {
  gamesAwaitingOutcome,
  readForecasts,
  recordForecasts,
  recordOutcomes,
} from "./live-store.ts";
import type { LiveForecastRow } from "./live.ts";

/**
 * Integration test against a real Postgres: runs only when
 * CALIBRATION_TEST_DATABASE_URL points at a database that has migration
 * 0040. Proves live forecasts are immutable: the database stamps the time,
 * refuses anything at or after kickoff, and refuses UPDATE, DELETE and
 * TRUNCATE on both tables. Rows carry a per-run game id prefix because
 * nothing can be deleted afterwards.
 */
const url = process.env["CALIBRATION_TEST_DATABASE_URL"];
const H = 3_600_000;
const run = `T${randomUUID().slice(0, 8)}`;
const row = (game: string, kickoffMs: number, p = 0.6): LiveForecastRow => ({
  model: "elo",
  modelVersion: "test",
  gameId: `${run}_${game}`,
  season: 2026,
  decision: "report",
  pHomeWin: p,
  kickoffMs,
  inputs: { test: true },
});

void describe(
  "live forecast immutability against Postgres (Task 006)",
  { skip: !url && "CALIBRATION_TEST_DATABASE_URL not set" },
  () => {
    const pool = new Pool({ connectionString: url });
    const db = drizzle({ client: pool, schema });
    const refused = async (q: Promise<unknown>, pattern: RegExp) => {
      await assert.rejects(q, (e: unknown) =>
        pattern.test(String(e instanceof Error ? (e.cause ?? e.message) : e)),
      );
    };
    after(async () => {
      await pool.end();
    });

    void it("records once; a repeat is ignored; at or after kickoff the database refuses", async () => {
      const k = Date.now() + 5 * H;
      assert.deepEqual(await recordForecasts(db, [row("A", k), row("B", k, 1)]), {
        inserted: 2,
        duplicates: 0,
        refusedByDatabase: 0,
      });
      assert.deepEqual(await recordForecasts(db, [row("A", k, 0.9), row("C", Date.now() - H)]), {
        inserted: 0,
        duplicates: 1,
        refusedByDatabase: 1,
      });
      const mine = (await readForecasts(db)).filter((f) => f.gameId.startsWith(run));
      assert.equal(mine.length, 2);
      assert.equal(mine.find((f) => f.gameId.endsWith("_A"))?.pHomeWin, 0.6);
    });
    void it("a client-supplied recorded_at is overwritten with the database clock", async () => {
      await db.execute(
        sql`INSERT INTO live_model_forecasts (model, model_version, game_id, season, decision, p_home_win, kickoff_at, recorded_at) VALUES ('elo', 'test', ${`${run}_D`}, 2026, 'report', 0.5, now() + interval '2 hours', '2020-01-01')`,
      );
      const d = (await readForecasts(db)).find((f) => f.gameId === `${run}_D`);
      assert.ok(d && Date.now() - d.recordedMs < 60_000);
    });
    void it("UPDATE, DELETE and TRUNCATE are refused on forecasts and outcomes", async () => {
      await refused(
        db.execute(
          sql`UPDATE live_model_forecasts SET p_home_win = 0.1 WHERE game_id LIKE ${`${run}%`}`,
        ),
        /append-only/,
      );
      await refused(
        db.execute(sql`DELETE FROM live_model_forecasts WHERE game_id LIKE ${`${run}%`}`),
        /append-only/,
      );
      await refused(db.execute(sql`TRUNCATE live_model_forecasts`), /append-only/);
      assert.equal(
        await recordOutcomes(db, [
          {
            gameId: `${run}_A`,
            season: 2026,
            kickoffMs: Date.now() + 5 * H,
            homeScore: 21,
            awayScore: 17,
            homeWon: 1,
            closingHomeProb: 0.62,
          },
        ]),
        1,
      );
      await refused(
        db.execute(sql`UPDATE live_model_outcomes SET home_won = 0 WHERE game_id = ${`${run}_A`}`),
        /append-only/,
      );
      await refused(
        db.execute(sql`DELETE FROM live_model_outcomes WHERE game_id = ${`${run}_A`}`),
        /append-only/,
      );
      await refused(db.execute(sql`TRUNCATE live_model_outcomes`), /append-only/);
    });
    void it("games awaiting an outcome are those with a forecast and no outcome row", async () => {
      const awaiting = (await gamesAwaitingOutcome(db)).filter((g) => g.startsWith(run)).sort();
      assert.deepEqual(awaiting, [`${run}_B`, `${run}_D`]);
    });
  },
);
