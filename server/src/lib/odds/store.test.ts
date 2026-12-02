import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import * as schema from "../../db/schema/index.ts";
import { consensusProbabilities, rawOddsSnapshots } from "../../db/schema/odds-snapshots.ts";
import { parseEvents, parseHistoricalEnvelope } from "./the-odds-api-parse.ts";
import { processSnapshot } from "./ingest.ts";
import { dbSink } from "./sink.ts";
import { getClosingConsensus, getConsensus } from "./read.ts";
import { upsertCanonicalGames } from "./store-schedule.ts";
import type { CanonicalGame } from "./schedule.ts";
import type { OddsSnapshot } from "./provider.ts";

/**
 * Integration test against a real Postgres: runs only when
 * ODDS_TEST_DATABASE_URL points at a database that has migration 0039.
 * Proves the natural keys make writes idempotent and that the SQL as_of
 * predicate matches the pure selectors.
 */
const url = process.env["ODDS_TEST_DATABASE_URL"];
const fixture: unknown = JSON.parse(
  readFileSync(new URL("./fixtures/odds-api-historical.json", import.meta.url), "utf8"),
);
const env = parseHistoricalEnvelope(fixture);
const K = Date.parse("2023-09-08T00:20:00Z");
const game: CanonicalGame = {
  gameId: "2023_01_DET_KC",
  season: 2023,
  week: 1,
  seasonType: "REG",
  homeTeamKey: "nfl:KC",
  awayTeamKey: "nfl:DET",
  kickoffMs: K,
  neutral: false,
  espnId: "401547353",
  homeScore: 20,
  awayScore: 21,
};
const snapAt = (ms: number): OddsSnapshot => ({
  provider: "the-odds-api",
  mode: "historical",
  requestedAt: ms + 60_000,
  snapshotAt: ms,
  previousSnapshotAt: null,
  nextSnapshotAt: null,
  events: parseEvents(env?.data).events,
  rejected: 0,
  creditsRemaining: 4000,
  creditsUsed: 30,
});

void describe(
  "store + read against Postgres (Task 001)",
  { skip: !url && "ODDS_TEST_DATABASE_URL not set" },
  () => {
    const pool = new Pool({ connectionString: url });
    const db = drizzle({ client: pool, schema });
    const count = async (t: typeof rawOddsSnapshots | typeof consensusProbabilities) =>
      Number((await db.select({ n: sql<string>`count(*)` }).from(t))[0]?.n);

    before(async () => {
      for (const t of [
        "consensus_probabilities",
        "no_vig_probabilities",
        "raw_odds_snapshots",
        "game_mapping",
        "odds_snapshot_fetches",
        "canonical_games",
      ])
        await db.execute(sql.raw(`DELETE FROM ${t}`));
      await upsertCanonicalGames(db, [game]);
    });
    after(async () => pool.end());

    void it("writing the same snapshot twice inserts nothing twice; the fetch ledger marks it done", async () => {
      const sink = dbSink(db, "the-odds-api", "historical");
      const snap = snapAt(K - 3_600_000);
      const { matches, derived } = processSnapshot(snap, [game], "proportional");
      await sink.write(snap, matches, derived);
      const raw1 = await count(rawOddsSnapshots);
      const con1 = await count(consensusProbabilities);
      assert.equal(raw1, 3);
      assert.equal(con1, 3);
      await sink.write(snap, matches, derived);
      assert.equal(await count(rawOddsSnapshots), raw1);
      assert.equal(await count(consensusProbabilities), con1);
      assert.equal(await sink.alreadyFetched(snap.requestedAt), true);
      assert.equal(await sink.alreadyFetched(snap.requestedAt + 1), false);
    });

    void it("getConsensus honours as_of and never returns an in-play row", async () => {
      const sink = dbSink(db, "the-odds-api", "historical");
      for (const ms of [K - 24 * 3_600_000, K - 5 * 60_000, K + 10 * 60_000]) {
        const snap = snapAt(ms);
        const { matches, derived } = processSnapshot(snap, [game], "proportional");
        await sink.write(snap, matches, derived);
      }
      // in-play snapshot: raw rows stored and flagged, no consensus
      const inPlay = await db
        .select({ n: sql<string>`count(*)` })
        .from(rawOddsSnapshots)
        .where(sql`in_play = true`);
      assert.equal(Number(inPlay[0]?.n), 3);
      const before24 = await getConsensus(db, game.gameId, new Date(K - 48 * 3_600_000));
      assert.equal(before24, null);
      const at2h = await getConsensus(db, game.gameId, new Date(K - 2 * 3_600_000));
      assert.equal(at2h?.asOf.getTime(), K - 24 * 3_600_000);
      const atKick = await getConsensus(db, game.gameId, new Date(K));
      assert.equal(atKick?.asOf.getTime(), K - 5 * 60_000);
      const afterGame = await getConsensus(db, game.gameId, new Date(K + 3 * 3_600_000));
      assert.equal(afterGame?.asOf.getTime(), K - 5 * 60_000);
      const closing = await getClosingConsensus(db, game.gameId);
      assert.ok(closing);
      assert.equal(closing.asOf.getTime(), K - 5 * 60_000);
      assert.equal(closing.aggregateMethod, "median");
      assert.deepEqual(closing.books, ["draftkings", "pinnacle"]);
      const weighted = await getClosingConsensus(db, game.gameId, { aggregate: "weighted" });
      assert.ok(weighted);
      assert.notEqual(weighted.homeProb, closing.homeProb);
    });
  },
);
