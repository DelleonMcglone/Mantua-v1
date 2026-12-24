import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { reversal } from "./events.ts";
import { buy, ev, fee, LIVE, PAPER, T0 } from "./ledger-fake.ts";
import { markKey } from "./mark.ts";
import { positionsAt } from "./positions.ts";
import { getBalances, getPositions } from "./read.ts";
import { reconciliationAlerts } from "./reconcile-alerts.ts";
import { reconcileAccount } from "./reconcile-run.ts";
import { portfolioStateAt } from "./state-read.ts";
import { accountsOf, appendEvents, createAccount, eventsOf } from "./store.ts";
import { fixtureReader } from "./venue-report.ts";
import { vaultFrom } from "./vault.ts";
import { testWipe } from "../test-wipe.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 7).toString("base64"));
const WIPE = testWipe([
  "ledger_events",
  "portfolio_accounts",
  "portfolio_fx_rates",
  "reconciliation_runs",
  "reconciliation_issues",
  "portfolio_audit_log",
]);

void describe(
  "the ledger in Postgres (Task 022)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(WIPE);
      await createAccount(db, vault, PAPER);
      await createAccount(db, vault, LIVE, "0xAnonymizedFixtureAddress00000000000000AB12");
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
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
    void it("get_balances and get_positions by account type, at any past time", async () => {
      const far = Date.now() + 1e12;
      const paper = await getBalances(db, "paper", far);
      // 1000 − 50 − 0.5, then the duplicate buy and its reversal cancel
      assert.deepEqual(
        [
          paper.accountType,
          paper.accounts.length,
          paper.accounts.at(0)?.cash,
          paper.totals.cashUsd,
        ],
        ["paper", 1, 949.5, 949.5],
      );
      // before the first event the account is empty
      assert.equal((await getBalances(db, "paper", T0)).accounts.at(0)?.cash, 0);
      const live = await getBalances(db, "live", far);
      assert.deepEqual(
        [
          live.accountType,
          live.accounts.at(0)?.cash,
          live.accounts.at(0)?.cashUsd,
          live.totals.cashUsd,
        ],
        ["live", 200, null, null],
      );
      const pos = await getPositions(db, "paper", far);
      assert.deepEqual(
        pos.positions.map((p) => [p.contractId, p.quantity, p.costBasis, p.accountType, p.gameId]),
        [["c1", 100, 50.5, "paper", "unmapped"]],
      );
      assert.deepEqual(pos.byGame, [
        { gameId: "unmapped", venues: ["polymarket"], positions: 1, costBasis: 50.5 },
      ]);
      assert.deepEqual((await getPositions(db, "live", far)).positions, []);
      assert.deepEqual((await getPositions(db, "paper", T0)).positions, []);
    });
    void it("marks: no data is stale and never current; a settled market is worth its payout; PortfolioState reads them", async () => {
      const far = Date.now() + 1e12;
      const state = await portfolioStateAt(db, "paper", far);
      assert.ok(state.ok);
      const m = state.marks.get(markKey(PAPER.id, "c1"));
      assert.deepEqual(
        [m?.stale, m?.current, m?.staleReasons.includes("unknown contract")],
        [true, null, true],
      );
      // with no mark the position counts at cost: 949.5 cash + 50.5
      assert.deepEqual(
        [
          state.state.capitalUsd(),
          state.state.availableUsd(),
          state.state.exposureUsd(),
          state.staleMarks,
        ],
        [1000, 949.5, 50.5, ["c1"]],
      );
      const live = await portfolioStateAt(db, "live", far);
      assert.match(live.ok ? "" : live.reason, /^no dollar rate for USDC/);
      await db.insert(schema.venueContractStatus).values({
        venue: "polymarket",
        contractId: "c1",
        status: "settled",
        result: "yes",
        observedAt: new Date(T0 + 5 * 3_600_000),
        termsEffectiveDate: "2026-08-11",
      });
      await db.insert(schema.contractSettlements).values({
        venue: "polymarket",
        contractId: "c1",
        canonicalGameId: null,
        settledAt: new Date(T0 + 5 * 3_600_000),
        observedAt: new Date(T0 + 5 * 3_600_000),
        actualPayout: "1",
        predictedPayout: "1",
        predictedReason: "test",
        delayHours: "1",
        judgedForTime: true,
        flags: [],
        statuses: [],
      });
      const settled = (await portfolioStateAt(db, "paper", far)).marks.get(markKey(PAPER.id, "c1"));
      assert.deepEqual(
        [settled?.basis, settled?.stale, settled?.current?.exitValue],
        ["settlement payout", false, 100],
      );
      // the venue has settled but the payout is not in the ledger yet: the position is pending settlement
      assert.equal(
        (await getPositions(db, "paper", far)).positions.at(0)?.status,
        "pending settlement",
      );
      assert.equal((await getBalances(db, "paper", far)).accounts.at(0)?.pendingSettlement, 50.5);
      await db.execute(sql`DELETE FROM venue_contract_status WHERE contract_id = 'c1'`);
      await db.execute(sql`DELETE FROM contract_settlements WHERE contract_id = 'c1'`);
    });
    void it("reconciliation runs: paper, no reader, matched, issues with an alert, an outage, and a key that can trade", async () => {
      const now = Date.now();
      const report = (cash: number) => ({
        fetchedAt: now,
        cash,
        lockedInOrders: null,
        positions: [],
      });
      assert.equal(
        (await reconcileAccount(db, PAPER, fixtureReader({ report: report(0) }), now, "test"))
          .status,
        "paper",
      );
      assert.equal(
        (await reconcileAccount(db, LIVE, null, now, "test")).status,
        "no approved reader",
      );
      assert.deepEqual(await reconciliationAlerts(db), []);
      assert.equal(
        (await reconcileAccount(db, LIVE, fixtureReader({ report: report(200) }), now, "test"))
          .status,
        "matched",
      );
      const off = await reconcileAccount(
        db,
        LIVE,
        fixtureReader({ report: report(150) }),
        now,
        "test",
      );
      assert.deepEqual(
        [off.status, off.issues.at(0)?.kind, off.issues.at(0)?.difference],
        ["issues", "cash", 50],
      );
      const alert = (await reconciliationAlerts(db)).at(0);
      assert.deepEqual([alert?.id, alert?.severity], ["portfolio-reconciliation", "warn"]);
      assert.match(alert?.detail ?? "", /missing event: a deposit, withdrawal or fee/);
      // an issue is resolved by appending the missing event and reconciling again
      await appendEvents(db, vault, [
        ev({
          type: "withdrawal",
          amount: -50,
          accountId: LIVE.id,
          currency: "USDC",
          source: "venue",
          venueRecordId: "w-1",
          venueTime: now - 1_000,
        }),
      ]);
      assert.equal(
        (await reconcileAccount(db, LIVE, fixtureReader({ report: report(150) }), now, "test"))
          .status,
        "matched",
      );
      assert.deepEqual(await reconciliationAlerts(db), []);
      const down = await reconcileAccount(
        db,
        LIVE,
        fixtureReader({ report: report(150), fail: "503 from the venue" }),
        now,
        "test",
      ).catch((e: unknown) => e);
      assert.ok(down instanceof Error && /503/.test(down.message));
      await assert.rejects(
        reconcileAccount(
          db,
          LIVE,
          fixtureReader({ report: report(150), permissions: ["read", "trade"] }),
          now,
          "test",
        ),
        /not read-only/,
      );
      // every live read was audited; paper reads are not; nothing stored can be edited
      const audits = await db.execute(
        sql`SELECT actor, account_type, account_id, action FROM portfolio_audit_log`,
      );
      assert.ok(
        audits.rows.length >= 3 &&
          audits.rows.every((r) => r["account_type"] === "live" && r["account_id"] === "live-1"),
      );
      await assert.rejects(
        db.execute(sql`UPDATE reconciliation_issues SET derived = 0`),
        /append-only|Failed query/,
      );
      await assert.rejects(
        db.execute(sql`DELETE FROM portfolio_audit_log`),
        /append-only|Failed query/,
      );
    });
  },
);
