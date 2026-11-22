import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { reversal } from "./events.ts";
import { buy, ev, fee, LIVE, PAPER } from "./ledger-fake.ts";
import { positionsAt } from "./positions.ts";
import { accountsOf, appendEvents, createAccount, eventsOf } from "./store.ts";
import { vaultFrom } from "./vault.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 7).toString("base64"));
const WIPE = sql`TRUNCATE ledger_events, portfolio_accounts, portfolio_fx_rates, reconciliation_runs, reconciliation_issues, portfolio_audit_log`;

void describe(
  "the ledger in Postgres (Task 022)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    before(async () => {
      await db.execute(WIPE);
      await createAccount(db, vault, PAPER);
      await createAccount(db, vault, LIVE, "0xAnonymizedFixtureAddress00000000000000AB12");
    });
    after(async () => {
      await db.execute(WIPE);
      await pool.end();
    });
    void it("appends events, and reading the same venue history again adds nothing", async () => {
      const history = [
        ev({ type: "deposit", amount: 1000 }),
        buy("c1", 100, 0.5),
        fee("c1", "buy", -0.5),
      ];
      const first = await appendEvents(db, vault, history);
      assert.deepEqual([first.appended.length, first.skipped], [3, 0]);
      const again = await appendEvents(db, vault, history);
      assert.deepEqual([again.appended.length, again.skipped], [0, 3]);
      const stored = await eventsOf(db, PAPER.id);
      assert.deepEqual(
        stored.map((e) => [e.type, e.amount]),
        [
          ["deposit", 1000],
          ["fill", -50],
          ["fee", -0.5],
        ],
      );
      assert.equal(positionsAt(stored, Date.now() + 1e12).at(0)?.costBasis, 50.5);
    });
    void it("an event is never edited or deleted; a correction is a reversing event, once", async () => {
      await assert.rejects(
        db.execute(sql`UPDATE ledger_events SET amount = 0`),
        /append-only|Failed query/,
      );
      await assert.rejects(db.execute(sql`DELETE FROM ledger_events`), /append-only|Failed query/);
      const dup = await appendEvents(db, vault, [
        buy("c1", 100, 0.5, { venueRecordId: "entered-twice" }),
      ]);
      const stored = (await eventsOf(db, PAPER.id)).find((e) => e.id === dup.appended.at(0));
      assert.ok(stored);
      await appendEvents(db, vault, [reversal(stored, "entered twice")]);
      const now = await eventsOf(db, PAPER.id);
      assert.equal(positionsAt(now, Date.now() + 1e12).at(0)?.quantity, 100);
      // a second reversal of the same event is refused by the database
      await assert.rejects(
        appendEvents(db, vault, [reversal(stored, "again")]),
        /ledger_events_one_reversal|Failed query/,
      );
    });
    void it("invalid events, unknown accounts and the wrong currency are refused", async () => {
      await assert.rejects(
        appendEvents(db, vault, [ev({ type: "deposit", amount: -5 })]),
        /a deposit is cash in/,
      );
      await assert.rejects(
        appendEvents(db, vault, [ev({ type: "deposit", amount: 5, accountId: "nobody" })]),
        /unknown account/,
      );
      await assert.rejects(
        appendEvents(db, vault, [ev({ type: "deposit", amount: 5, accountId: LIVE.id })]),
        /the account is in USDC/,
      );
      await assert.rejects(
        db.execute(
          sql`INSERT INTO ledger_events (account_id, venue, type, amount, currency, venue_time, source) VALUES ('paper-1', 'polymarket', 'adjustment', 1, 'USD', now(), 'venue')`,
        ),
        /ledger_events_adjustment|Failed query/,
      );
    });
    void it("account identifiers and venue record ids are sealed at rest, and accounts are listed by type only", async () => {
      await appendEvents(db, vault, [
        ev({
          type: "deposit",
          amount: 200,
          accountId: LIVE.id,
          currency: "USDC",
          source: "venue",
          venueRecordId: "0xfeedface-17",
        }),
      ]);
      const raw = await db.execute(
        sql`SELECT identifier_enc, identifier_hint FROM portfolio_accounts WHERE id = 'live-1'`,
      );
      const row = raw.rows.at(0) as { identifier_enc: string; identifier_hint: string };
      assert.equal(row.identifier_hint, "…AB12");
      assert.ok(!row.identifier_enc.includes("Anonymized"));
      assert.equal(vault.open(row.identifier_enc), "0xAnonymizedFixtureAddress00000000000000AB12");
      const events = await db.execute(
        sql`SELECT venue_record_enc, venue_record_key FROM ledger_events WHERE account_id = 'live-1'`,
      );
      assert.ok(!JSON.stringify(events.rows).includes("feedface"));
      assert.equal((await eventsOf(db, LIVE.id)).at(0)?.venueRecordId, null);
      assert.equal((await eventsOf(db, LIVE.id, vault)).at(0)?.venueRecordId, "0xfeedface-17");
      assert.deepEqual(
        (await accountsOf(db, "paper")).map((a) => a.id),
        ["paper-1"],
      );
      assert.deepEqual(
        (await accountsOf(db, "live")).map((a) => a.id),
        ["live-1"],
      );
    });
  },
);
