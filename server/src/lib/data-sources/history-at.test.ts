import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../db/schema/index.ts";
import { recordLineHistory } from "../schedule/line-history.ts";
import { eventContentHash, recordEventRevisions } from "../sports/event-revisions.ts";
import { eventAt, lineAt } from "./history-at.ts";

const migration = (name: string) =>
  readFileSync(new URL(`../../../drizzle/migrations/${name}.sql`, import.meta.url), "utf8");

test(
  "0091 preserves legacy history and enforces replay cutoffs and append-only writes",
  { skip: !process.env.HISTORY_FIXTURE_URL },
  async () => {
    const client = new pg.Client({ connectionString: process.env.HISTORY_FIXTURE_URL });
    await client.connect();
    try {
      await client.query(
        "begin; create schema history_fixture; set local search_path = history_fixture; create table events(id uuid primary key)",
      );
      await client.query(migration("0081_event_revisions"));
      await client.query(migration("0084_event_line_history"));
      const id = "00000000-0000-0000-0000-000000000001";
      await client.query("insert into events values ($1)", [id]);
      const copy = {
        eventId: id,
        provider: "espn",
        status: "scheduled",
        homeScore: null,
        awayScore: null,
        startsAt: new Date(100000),
      };
      const insert =
        "insert into event_revisions(event_id, provider,status,starts_at,observed_at,content_hash) values ($1,'espn','scheduled',to_timestamp(100),'2026-01-01',$2)";
      await client.query(insert, [id, eventContentHash(copy)]);
      await client.query(
        "insert into event_line_history(provider,provider_event_id,league_slug,book,kind,home_bps,away_bps,starts_at,read_at) values ('espn','legacy','nba','X','current',5000,5000,to_timestamp(100),'2026-01-01')",
      );
      await client.query(migration("0091_history_availability"));
      await client.query(migration("0091_history_availability"));
      const db = drizzle(client, { schema });
      const key = {
        provider: "espn",
        leagueSlug: "nba",
        providerEventId: "g",
        book: "X",
        kind: "current",
      } as const;
      const future = new Date("2100-01-01");
      assert.equal(await eventAt(db, id, future), null);
      assert.equal(await lineAt(db, { ...key, providerEventId: "legacy" }, future), null);
      assert.equal(await recordEventRevisions(db, [copy]), 1);
      assert.equal(await recordEventRevisions(db, [copy]), 0);
      const legacyRead = [
        {
          providerEventId: "legacy",
          startsAt: 100,
          books: [{ book: "X", current: { homeBps: 5000, awayBps: 5000 } }],
        },
      ];
      assert.equal(await recordLineHistory(db, "espn", "nba", legacyRead), 1);
      assert.equal(await recordLineHistory(db, "espn", "nba", legacyRead), 0);
      assert.ok((await lineAt(db, { ...key, providerEventId: "legacy" }, future))?.contentHash);
      const prices = { homeBps: 5500, awayBps: 4500 };
      const write = (league: string, start: number) =>
        recordLineHistory(
          db,
          "espn",
          league,
          [
            {
              providerEventId: "g",
              startsAt: start,
              books: [{ book: "X", open: prices, current: prices }],
            },
          ],
          new Date("2026-01-01"),
        );
      assert.equal(await write("nba", 100), 2);
      assert.equal(await write("nba", 100), 0);
      assert.equal(await write("nba", 200), 1);
      assert.equal(await write("wnba", 300), 2);
      const before = new Date("2026-01-02");
      assert.equal(await eventAt(db, id, before), null);
      assert.equal(await lineAt(db, key, before), null);
      assert.equal((await eventAt(db, id, future))?.id, 2);
      assert.equal((await lineAt(db, key, future))?.startsAt.getTime(), 200000);
      assert.equal(
        (await lineAt(db, { ...key, kind: "open" }, future))?.startsAt.getTime(),
        100000,
      );
      assert.equal(
        (await lineAt(db, { ...key, leagueSlug: "wnba" }, future))?.startsAt.getTime(),
        300000,
      );
      // A future observation is never usable even if inserted earlier.
      await client.query(
        "insert into event_revisions(event_id,provider,status,starts_at,observed_at,available_at,content_hash) values ($1,'espn','final',now(),'2099-01-01T00:00:00Z','2098-01-01T00:00:00Z','later')",
        [id],
      );
      assert.equal((await eventAt(db, id, new Date("2098-06-01")))?.id, 2);
      assert.equal((await eventAt(db, id, new Date("2099-01-01")))?.id, 3);
      assert.equal(await lineAt(db, { ...key, book: "unknown" }, future), null);
      assert.equal(await lineAt(db, key, new Date(NaN)), null);
      const refused = async (statement: string) => {
        await client.query("savepoint mutation");
        await assert.rejects(
          client.query(statement),
          // 23001 = restrict_violation, the code recovery handlers catch.
          (e: Error & { code?: string }) => /append-only/.test(e.message) && e.code === "23001",
          statement,
        );
        await client.query("rollback to mutation");
      };
      const lineRows = async () =>
        Number(
          (await client.query<{ count: string }>("select count(*) from event_line_history")).rows[0]
            ?.count,
        );
      const guards = async () =>
        (
          await client.query(
            "select tgname, tgenabled from pg_trigger where tgrelid = 'event_line_history'::regclass and not tgisinternal order by tgname",
          )
        ).rows.map((r: { tgname: string; tgenabled: string }) => `${r.tgname}:${r.tgenabled}`);
      const mutations = [
        "update event_line_history set home_bps=1",
        "delete from event_line_history",
        "delete from event_revisions",
        // MG-6: a row trigger never fires for TRUNCATE; each form must be refused.
        "truncate event_line_history",
        "truncate table event_line_history restart identity",
        "truncate event_line_history cascade",
        "truncate only event_line_history",
        "truncate event_revisions, event_line_history",
      ];
      const startRows = await lineRows();
      for (const statement of mutations) await refused(statement);
      assert.equal(await lineRows(), startRows);
      assert.deepEqual(await guards(), [
        "event_line_history_immutable:O",
        "event_line_history_no_truncate:O",
      ]);

      // Appending is still allowed, and the new row is as protected as the old.
      const added = await client.query<{ id: string }>(
        "insert into event_line_history(provider,provider_event_id,league_slug,book,kind,home_bps,away_bps,starts_at) values ('espn','mg6','nba','X','current',5000,5000,to_timestamp(100)) returning id",
      );
      const addedId = added.rows[0]?.id;
      assert.ok(addedId);
      assert.equal(await lineRows(), startRows + 1);
      for (const statement of mutations) await refused(statement);

      // The documented correction (docs/ops/line-history-corrections.md):
      // one row by id, with the row guard lifted for that statement only.
      await client.query("savepoint correction");
      await client.query(
        "alter table event_line_history disable trigger event_line_history_immutable",
      );
      const removed = await client.query("delete from event_line_history where id = $1", [addedId]);
      assert.equal(removed.rowCount, 1);
      // Lifting the row guard does not lift the TRUNCATE refusal.
      await refused("truncate event_line_history");
      await client.query(
        "alter table event_line_history enable trigger event_line_history_immutable",
      );
      await client.query("release savepoint correction");
      assert.equal(await lineRows(), startRows);
      assert.deepEqual(await guards(), [
        "event_line_history_immutable:O",
        "event_line_history_no_truncate:O",
      ]);
      for (const statement of mutations) await refused(statement);

      // Recovery: a removed row is restored by INSERT with its id.
      await client.query(
        "insert into event_line_history(id,provider,provider_event_id,league_slug,book,kind,home_bps,away_bps,starts_at) values ($1,'espn','mg6','nba','X','current',5000,5000,to_timestamp(100))",
        [addedId],
      );
      assert.equal(await lineRows(), startRows + 1);

      // A correction that is rolled back leaves both guards in force.
      await client.query("savepoint abandoned");
      await client.query(
        "alter table event_line_history disable trigger event_line_history_immutable",
      );
      await client.query("rollback to abandoned");
      for (const statement of mutations) await refused(statement);

      // Applying the migration again changes nothing (every statement is idempotent).
      await client.query(migration("0091_history_availability"));
      assert.deepEqual(await guards(), [
        "event_line_history_immutable:O",
        "event_line_history_no_truncate:O",
      ]);
      assert.equal(await lineRows(), startRows + 1);
    } finally {
      await client.query("rollback");
      await client.end();
    }
  },
);
