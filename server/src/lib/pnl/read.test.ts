import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { fee, PAPER } from "../ledger/ledger-fake.ts";
import { appendEvents, createAccount } from "../ledger/store.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { fillComparisons } from "./fills-feed.ts";
import { getPnl, getPositionPnl } from "./get-pnl.ts";
import { END, EVENTS } from "./pnl-fake.ts";
import { pnlSeries } from "./series-read.ts";
import { pnlAlerts, recordedMethods, recordPnl } from "./store.ts";
import { testWipe } from "../test-wipe.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 9).toString("base64"));
const WIPE = testWipe([
  "ledger_events",
  "portfolio_accounts",
  "portfolio_fx_rates",
  "reconciliation_runs",
  "reconciliation_issues",
  "portfolio_audit_log",
  "pnl_records",
]);
// the settings file's first version (FIFO by default); any time works for the lot method in force
const NOW = Date.parse("2026-12-01T00:00:00Z");

void describe(
  "P&L from stored data (Task 023)",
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
      await appendEvents(db, vault, EVENTS);
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });
    void it("get_pnl names its type and methods, ties out, and is not final while marks are missing", async () => {
      const r = await getPnl(db, "paper", "all", "game", END, "exit", NOW);
      const a = r.accounts.at(0);
      assert.deepEqual(
        [r.accountType, r.lotMethod, r.markMethod, r.accounts.length],
        ["paper", "fifo", "exit", 1],
      );
      // no books are stored for these contracts, so both positions are carried at cost: realized 7.6, unrealized 0
      assert.deepEqual(
        [
          a?.realized.all.total,
          a?.realized.sales.fees,
          a?.unrealizedChange.total,
          a?.endEquity,
          a?.flows.net,
        ],
        [7.6, 0.4, 0, 1007.6, 1000],
      );
      assert.deepEqual(
        [a?.tieOut.ok, a?.tieOut.difference, a?.final, a?.unmarked],
        [true, 0, false, ["c1", "c2"]],
      );
      assert.deepEqual(
        [r.final, r.notFinalBecause],
        [false, ["paper-1: a mark is stale or missing"]],
      );
      assert.deepEqual(
        r.groups?.rows.map((g) => [g.group, g.positions, g.realized.total]),
        [["unmapped", 2, 7.6]],
      );
      assert.deepEqual((await getPnl(db, "live", "all", null, END, "exit", NOW)).accounts, []);
      // a paper account in dollars has a dollar view with no currency effect
      assert.deepEqual(a?.dollars.available ? a.dollars.currencyEffect : null, 0);
    });
    void it("as of a past time, and for a period: the P&L of that time and that period only", async () => {
      const early = await getPnl(
        db,
        "paper",
        "all",
        null,
        (EVENTS[2]?.venueTime ?? 0) + 1,
        "exit",
        NOW,
      );
      assert.deepEqual(
        [early.accounts.at(0)?.realized.all.total, early.accounts.at(0)?.endEquity],
        [0, 1000],
      );
      const day = await getPnl(
        db,
        "paper",
        "day",
        null,
        (EVENTS[5]?.venueTime ?? 0) + 1,
        "exit",
        NOW,
      );
      // the day of the sale: 7.6 realized, no flow, and it ties to that day's two ends
      const d = day.accounts.at(0);
      assert.deepEqual(
        [d?.realized.all.total, d?.flows.net, d?.tieOut.ok, day.period.kind],
        [7.6, 0, true, "day"],
      );
    });
    void it("get_position_pnl: one position with its lots, closes and events", async () => {
      const p = await getPositionPnl(db, "paper-1:c1", END, NOW);
      assert.deepEqual(
        [
          p?.accountType,
          p?.lotMethod,
          p?.pnl.lots.length,
          p?.pnl.realizedEvents.length,
          p?.events.length,
        ],
        ["paper", "fifo", 1, 1, 4],
      );
      assert.equal(await getPositionPnl(db, "paper-1:nothing", END, NOW), null);
      assert.equal(await getPositionPnl(db, "nobody:c1", END, NOW), null);
    });
    void it("the series: periods add up to the total, each ties out, with an equity curve and both returns", async () => {
      const s = await pnlSeries(db, "paper", "day", END, NOW);
      assert.ok(s.rows.length >= 2 && s.rows.every((r) => r.tiesOut && r.accountType === "paper"));
      assert.equal(s.rows.at(-1)?.cumulative, 7_600_000n);
      assert.equal(
        s.rows.reduce((a, r) => a + r.total, 0n),
        7_600_000n,
      );
      assert.equal(s.curve.at(-1)?.equity, 1007.6);
      // 7.6 earned on 1000 put in; the time-weighted figure is the same with a single deposit at the start
      assert.deepEqual(s.returns, [
        { accountId: "paper-1", totalPnl: 7.6, simple: 0.0076, timeWeighted: 0.0076 },
      ]);
      assert.deepEqual((await pnlSeries(db, "live", "day", END, NOW)).rows, []);
    });
    void it("results are recorded with their lot method; a failing tie-out alerts and is not final; a fill with no call is skipped by the Task 016 feed", async () => {
      const r = await getPnl(db, "paper", "all", null, END, "exit", NOW);
      for (const p of r.states.periods) await recordPnl(db, NOW, r.period, p, "exit");
      assert.deepEqual(await pnlAlerts(db), []);
      assert.deepEqual(await recordedMethods(db), [
        { accountId: "paper-1", lotMethod: "fifo", results: 1 },
      ]);
      await assert.rejects(
        db.execute(sql`UPDATE pnl_records SET ties_out = true`),
        /append-only|Failed query/,
      );
      const feed = await fillComparisons(db, "paper", END, NOW);
      assert.deepEqual([feed.comparisons.length, feed.bias.n, feed.skipped.length], [0, 0, 2]);
      // a fee on a contract with no fill cannot be placed: the tie-out fails by its amount
      await appendEvents(db, vault, [
        fee("c9", "buy", -0.75, { venueTime: END - 1_000, venueRecordId: "orphan-fee" }),
      ]);
      const bad = await getPnl(db, "paper", "all", null, END, "exit", NOW);
      assert.deepEqual(
        [bad.accounts.at(0)?.tieOut.ok, bad.accounts.at(0)?.tieOut.difference, bad.final],
        [false, -0.75, false],
      );
      assert.ok(bad.notFinalBecause.includes("paper-1: the tie-out fails"));
      for (const p of bad.states.periods) await recordPnl(db, NOW, bad.period, p, "exit");
      const alert = (await pnlAlerts(db)).at(0);
      assert.deepEqual([alert?.id, alert?.severity], ["pnl-tie-out", "critical"]);
      assert.match(alert?.detail ?? "", /Difference -0\.75 USD .* This P&L is not final\./);
    });
  },
);
