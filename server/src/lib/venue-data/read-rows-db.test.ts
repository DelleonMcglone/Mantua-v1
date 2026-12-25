/**
 * The newest stored rows per contract, on a real Postgres (runs only when
 * VENUE_TEST_DATABASE_URL is set): the same rows as reading everything and
 * keeping the newest, found through the index. Without it a preview read the
 * whole table of books in production and ran into the query timeout.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import {
  contractsInWindow,
  latestBook,
  latestStats,
  latestStatuses,
  latestTops,
  latestTrades,
  lowestAsk,
} from "./read-rows.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const T = Date.parse("2026-12-20T00:00:00Z");
const IDS = ["rr-1", "rr-2", "rr-3", "rr-poly", "rr-kalshi", "rr-none"];
const TABLES = [
  "venue_book_snapshots",
  "venue_top_of_book",
  "venue_trades",
  "venue_contract_status",
  "venue_market_stats",
];

void describe(
  "newest stored rows (Postgres)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const wipe = async () => {
      for (const t of TABLES)
        await db.execute(sql`delete from ${sql.identifier(t)} where contract_id like 'rr-%'`);
    };
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await wipe();
      // two venues, equal times and set-aside rows included; many other contracts beside them
      await db.execute(sql`
        insert into venue_book_snapshots
          (venue, contract_id, market_id, venue_ts, received_at, source, bids, asks, terms_effective_date, quarantined_at)
        select v, c, 'm', ts, ts, s, case when i % 3 = 0 then '[]' else '[["0.4","10"]]' end::jsonb,
               jsonb_build_array(jsonb_build_array((0.5 + (i % 7) / 100.0)::text, '10')), '2026-11-21',
               case when i % 5 = 0 then ts end
        from unnest(array['polymarket', 'kalshi']) v, unnest(array['rest', 'stream']) s,
             unnest(array['rr-1', 'rr-2', 'rr-3', 'rr-poly', 'rr-kalshi']) c, generate_series(1, 60) i,
             lateral (select to_timestamp(${T / 1000}::float8) + make_interval(mins => i) as ts) x
        -- one venue only, and one contract whose newest rows change venue half way
        where not (c = 'rr-poly' and v = 'kalshi') and not (c = 'rr-kalshi' and v = 'polymarket')
          and not (c = 'rr-2' and v = case when i <= 30 then 'kalshi' else 'polymarket' end)`);
      await db.execute(sql`
        insert into venue_book_snapshots
          (venue, contract_id, market_id, venue_ts, received_at, source, bids, asks, terms_effective_date)
        select 'polymarket', 'rr-other-' || (i % 400), 'm', ts, ts, 'rest', '[]', '[]', '2026-11-21'
        from generate_series(1, 40000) i,
             lateral (select to_timestamp(${T / 1000}::float8) + make_interval(secs => i) as ts) x`);
      for (const t of TABLES) await db.execute(sql`analyze ${sql.identifier(t)}`);
    });
    after(async () => {
      await wipe();
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });

    void it("gives the newest usable book at every moment, whichever venue has it", async () => {
      for (const id of IDS)
        for (const withBids of [false, true])
          for (const minute of [0, 1, 5, 10, 33, 60, 90]) {
            const at = new Date(T + minute * 60_000);
            const all = await db.execute<{ id: string }>(sql`
              select id from venue_book_snapshots
              where contract_id = ${id} and received_at <= ${at} and quarantined_at is null
                and (${!withBids} or jsonb_array_length(bids) > 0)
              order by received_at desc, id desc limit 1`);
            const got = await latestBook(db, id, at, { withBids });
            assert.equal(got?.id ?? null, all.rows[0] ? Number(all.rows[0].id) : null, id);
          }
    });
    void it("the lowest ask is over the newest book and all since, on every venue", async () => {
      const [from, to] = [new Date(T + 20 * 60_000), new Date(T + 31 * 60_000)];
      const all = await db.execute<{ p: string }>(sql`
        select min((a ->> 0)::numeric) p from venue_book_snapshots, jsonb_array_elements(asks) a
        where contract_id = 'rr-2' and quarantined_at is null
          and received_at > ${from} and received_at <= ${to}`);
      assert.equal(await lowestAsk(db, "rr-2", from, to), Number(all.rows[0]?.p));
      for (const id of ["rr-poly", "rr-kalshi"])
        assert.notEqual(await lowestAsk(db, id, from, to), null, id);
    });
    void it("lists a venue's contracts with a usable row in a window, without reading the table", async () => {
      const seen: [string, unknown[]][] = [];
      const spy = drizzle({
        client: pool,
        schema,
        logger: { logQuery: (q, p) => seen.push([q, p]) },
      });
      const t = schema.venueBookSnapshots;
      for (const venue of ["polymarket", "kalshi", "nobody"])
        for (const [a, b] of [
          [0, 90],
          [4, 6],
          [5, 5],
          [31, 31],
          [700, 800],
        ] as const) {
          const [from, to] = [T + a * 60_000, T + b * 60_000];
          const all = await db.execute<{ id: string }>(sql`
            select distinct contract_id id from venue_book_snapshots
            where venue = ${venue} and received_at between ${new Date(from)} and ${new Date(to)}
              and quarantined_at is null order by 1`);
          assert.deepEqual(
            await contractsInWindow(spy, t, venue, from, to),
            all.rows.map((r) => r.id),
            `${venue} ${String(a)}-${String(b)}`,
          );
        }
      const [text, params] = seen[0] ?? ["", []];
      const plan = await pool.query<{ "QUERY PLAN": string }>(
        `explain ${text}`,
        params.map((p) => (p instanceof Date ? p.toISOString() : p)),
      );
      const lines = plan.rows.map((r) => r["QUERY PLAN"]).join("\n");
      assert.doesNotMatch(lines, /Seq Scan on venue_/, lines);
    });
    void it("no read goes through a whole table", async () => {
      const at = new Date(T + 90 * 60_000);
      const plans = [
        latestTops(db, IDS, at),
        latestTrades(db, IDS, at),
        latestStatuses(db, IDS, at),
        latestStats(db, IDS, at),
      ].map((q) => q.getSQL());
      const seen: string[] = [];
      const spy = drizzle({
        client: pool,
        schema,
        logger: { logQuery: (q, p) => seen.push(JSON.stringify([q, p])) },
      });
      await latestBook(spy, "rr-1", at);
      assert.equal(seen.length, 1);
      const [text, params] = JSON.parse(seen[0] ?? "[]") as [string, unknown[]];
      const read = await pool.query<{ "QUERY PLAN": string }>(`explain ${text}`, params);
      const book = read.rows.map((r) => r["QUERY PLAN"]).join("\n");
      assert.doesNotMatch(book, /Seq Scan on venue_/, book);
      assert.match(book, /venue_book_snapshots_(at|key)/);
      // the other tables are empty here, where a scan is right: their index must be usable
      const c = await pool.connect();
      try {
        await c.query("set enable_seqscan = off");
        const one = drizzle({ client: c, schema });
        for (const q of plans) {
          const r = await one.execute<{ "QUERY PLAN": string }>(sql`explain ${q}`);
          const plan = r.rows.map((x) => x["QUERY PLAN"]).join("\n");
          assert.match(plan, /Index Cond: \(\(\(venue\)::text = .* AND \(\(contract_id\)::text = /);
        }
      } finally {
        await c.query("reset enable_seqscan");
        c.release();
      }
    });
  },
);
