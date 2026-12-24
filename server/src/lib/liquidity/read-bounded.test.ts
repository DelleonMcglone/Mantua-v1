import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { venueBookSnapshots } from "../../db/schema/venue-data-books.ts";
import { venueContractMappings } from "../../db/schema/venue-data-contracts.ts";
import type { StoredBook } from "../costs/accuracy.ts";
import { getConsensus } from "../odds/read.ts";
import { liquidityHistory } from "../trade-quality/history-read.ts";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import { overTime, type LiquidityObs } from "./over-time.ts";
import { bookProfile } from "./profile.ts";
import { forEachBookSeries, LOOKBACK_MS } from "./read.ts";
import {
  addSlippageRows,
  slippageReport,
  slippageValidation,
  type SlippageRows,
} from "./slippage.ts";

/** Against a real, migrated Postgres: runs only when VENUE_TEST_DATABASE_URL is set. */
const url = process.env["VENUE_TEST_DATABASE_URL"];
const VENUE = "polymarket";
const NOW = Date.parse("2026-12-20T00:00:00Z");
const FROM = NOW - LOOKBACK_MS;
const H = 5 * 60_000;
const GAMES = ["T_BOUND_1", "T_BOUND_2", "T_BOUND_3"];

const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);

/** The read before 2026-12-24: every book of the window at once. */
async function wholeRead(db: DB) {
  const b = venueBookSnapshots;
  const rows = await db
    .select({ c: b.contractId, at: b.receivedAt, bids: b.bids, asks: b.asks })
    .from(b)
    .where(
      and(
        eq(b.venue, VENUE),
        gte(b.receivedAt, new Date(FROM)),
        lte(b.receivedAt, new Date(NOW)),
        isNull(b.quarantinedAt),
      ),
    )
    .orderBy(asc(b.contractId), asc(b.receivedAt));
  const books = new Map<string, StoredBook[]>();
  for (const r of rows) {
    const list = books.get(r.c) ?? [];
    list.push({
      t: r.at.getTime(),
      book: makeBook(levels(r.bids as [string, string][]), levels(r.asks as [string, string][])),
    });
    books.set(r.c, list);
  }
  const games = await db
    .select({
      c: venueContractMappings.contractId,
      gameId: canonicalGames.gameId,
      kickoff: canonicalGames.kickoffAt,
    })
    .from(venueContractMappings)
    .innerJoin(canonicalGames, eq(canonicalGames.gameId, venueContractMappings.canonicalGameId))
    .where(inArray(venueContractMappings.contractId, [...books.keys()]))
    .orderBy(asc(venueContractMappings.contractId));
  return games.map((g) => ({
    contractId: g.c,
    gameId: g.gameId,
    kickoff: g.kickoff.getTime(),
    books: books.get(g.c) ?? [],
  }));
}

void describe(
  "stored books one contract at a time (2026-12-24)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const clear = async () => {
      await db.execute(sql`TRUNCATE venue_book_snapshots`);
      await db.execute(sql`DELETE FROM venue_contract_mappings WHERE template_id = 'T-BOUND'`);
      await db.execute(sql`DELETE FROM canonical_games WHERE game_id LIKE 'T_BOUND_%'`);
    };
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(16016)");
      await clear();
      let s = 24;
      const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
      await db.insert(canonicalGames).values(
        GAMES.map((gameId, i) => ({
          gameId,
          season: 2026,
          week: 15,
          seasonType: "REG",
          homeTeamKey: "nfl:KC",
          awayTeamKey: "nfl:DET",
          kickoffAt: new Date(NOW - 86_400_000 * i - 3_600_000 * 5),
        })),
      );
      const rows: (typeof venueBookSnapshots.$inferInsert)[] = [];
      for (let c = 0; c < 12; c++) {
        const contractId = `${String(c * 7919)}x`;
        // Two contracts have no game; their books must not be read or counted.
        if (c < 10)
          await db.insert(venueContractMappings).values({
            venue: VENUE,
            contractId,
            status: "mapped",
            canonicalGameId: GAMES[c % 3],
            templateId: "T-BOUND",
            template: "test",
          });
        for (let t = FROM - 3_600_000; t < NOW + 3_600_000; t += 1 + Math.floor(r() * 3_600_000)) {
          const ask = 0.3 + Math.floor(r() * 40) / 100;
          const side = (best: number, dir: number): [string, string][] =>
            Array.from({ length: 1 + Math.floor(r() * 5) }, (_, i) => [
              (best + dir * i * 0.01).toFixed(2),
              String(10 + Math.floor(r() * 300)),
            ]);
          for (const at of [t, t + H + Math.floor(r() * 60_000)])
            rows.push({
              venue: VENUE,
              contractId,
              marketId: `m${String(c)}`,
              venueTs: new Date(at),
              receivedAt: new Date(at),
              source: "rest",
              bids: side(ask - 0.01 - Math.floor(r() * 4) / 100, -1),
              asks: side(ask, 1),
              termsEffectiveDate: "2026-09-01",
              quarantinedAt: c === 5 || r() < 0.03 ? new Date(at) : null,
            });
        }
      }
      for (let i = 0; i < rows.length; i += 500)
        await db
          .insert(venueBookSnapshots)
          .values(rows.slice(i, i + 500))
          .onConflictDoNothing();
    });
    after(async () => {
      await clear();
      await lock?.query("select pg_advisory_unlock(16016)");
      lock?.release();
      await pool.end();
    });

    void it("visits the same contracts, games and books as one read of everything", async () => {
      const seen: unknown[] = [];
      await forEachBookSeries(db, VENUE, FROM, NOW, (s) => void seen.push(s));
      const whole = await wholeRead(db);
      assert.equal(whole.length, 9, "ten mapped, one of them quarantined throughout");
      assert.deepEqual(seen, whole);
    });

    void it("the liquidity history is the same", async () => {
      const obs: LiquidityObs[] = [];
      for (const s of await wholeRead(db)) {
        const c = await getConsensus(db, s.gameId, new Date(NOW));
        for (const b of s.books) {
          const p = bookProfile(b.book);
          obs.push({
            venue: VENUE,
            contractId: s.contractId,
            t: b.t,
            kickoff: s.kickoff,
            spread: p.spread,
            depth2c: p.ask.bands.find((x) => x.band === 0.02)?.contracts ?? 0,
            consensus: Number(c?.homeProb ?? NaN) || null,
          });
        }
      }
      const got = await liquidityHistory(db, VENUE, NOW);
      assert.ok(obs.length > 1_000 && got.length > 3);
      assert.deepEqual(got, overTime(obs));
    });

    void it("the slippage comparison is the same", async () => {
      const delay = () => ({ expected: 0.001, sd: 0.004 });
      const rows: SlippageRows = new Map();
      await forEachBookSeries(db, VENUE, FROM, NOW, (s) => {
        addSlippageRows(rows, VENUE, s, H, delay);
      });
      const whole = slippageValidation(VENUE, await wholeRead(db), H, delay);
      assert.ok(whole.n > 100);
      assert.deepEqual(slippageReport(rows), whole);
    });
  },
);
