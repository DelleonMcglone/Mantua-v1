import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { buy, ev, fee, PAPER, sell, T0 } from "../ledger/ledger-fake.ts";
import { appendEvents, createAccount, eventsOf } from "../ledger/store.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { facts } from "../trade-quality/facts-fake.ts";
import { attributeAt, tradeReportCard } from "./attribute-read.ts";
import { testWipe } from "../test-wipe.ts";

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 3).toString("base64"));
const WIPE = testWipe([
  "ledger_events",
  "portfolio_accounts",
  "portfolio_fx_rates",
  "reconciliation_runs",
  "reconciliation_issues",
  "portfolio_audit_log",
  "pnl_records",
  "exposure_snapshots",
  "trade_calls",
]);
const NOW = Date.parse("2026-12-01T00:00:00Z");
const END = T0 + 500 * 3_600_000;

void describe(
  "attribution from stored data (Task 025)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    let callId = 0;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(WIPE);
      const f = facts({ contractId: "c1", asOf: T0, kickoffMs: T0 + 100 * 3_600_000 });
      const row = await db
        .insert(schema.tradeCalls)
        .values({
          contractId: "c1",
          side: "yes",
          gameId: f.gameId,
          asOf: new Date(T0),
          kickoffAt: new Date(f.kickoffMs),
          kind: "call",
          call: "Actionable",
          rulesVersion: 1,
          facts: f,
          assessment: {},
        })
        .returning({ id: schema.tradeCalls.id });
      callId = row.at(0)?.id ?? 0;
      await createAccount(db, vault, PAPER);
      await appendEvents(db, vault, [
        ev({ type: "deposit", amount: 1000, venueTime: T0 + 1 }),
        buy("c1", 100, 0.5, { venueTime: T0 + 2, links: { callId } }),
        fee("c1", "buy", -0.9, { venueTime: T0 + 3 }),
        sell("c1", 100, 0.7, { venueTime: T0 + 4 }),
      ]);
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });
    void it("attribute: the tie-out holds, the parts sum to Task 023's realized P&L, and it says paper", async () => {
      const r = await attributeAt(db, "all", "paper", null, END, NOW);
      assert.ok(r.produced);
      // Task 023: 70 − 50 − 0.9, with the call's decision mid 0.50 making execution 0. Expected 0.04 × 100 = 4;
      // predicted fees (0.512 − 0.50) × 100 = 1.2 against 0.9 actual: +0.3; luck 20 − 4 − 1.2 = 14.8
      assert.deepEqual(
        [
          r.accountType,
          r.trades,
          r.exact,
          r.attribution["realized"],
          r.attribution["expectedEdge"],
          r.attribution["fees"],
          r.attribution["luck"],
        ],
        ["paper", 1, true, 19.1, 4, 0.3, 14.8],
      );
      assert.equal(r.cards.at(0)?.sources.call, `trade_calls ${String(callId)}`);
      // no book is stored, so CLV is unavailable and says so
      assert.deepEqual([r.cards.at(0)?.clv.venue, r.skill.clvUnavailable], [null, 1]);
      const live = await attributeAt(db, "all", "live", null, END, NOW);
      assert.ok(live.produced && live.trades === 0 && live.accountType === "live");
    });
    void it("trade_report_card: one trade by its id, with its links; an unknown id gives nothing", async () => {
      const events = await eventsOf(db, PAPER.id);
      const [b, s] = [
        events.find((e) => e.side === "buy" && e.type === "fill"),
        events.find((e) => e.side === "sell"),
      ];
      const id = `paper-1:c1:${String(b?.id)}:${String(s?.id)}`;
      const c = await tradeReportCard(db, id, END, NOW);
      assert.deepEqual(
        [c?.accountType, c?.card.id, c?.card.call?.id, c?.card.process.grade, c?.card.pnl.total],
        ["paper", id, callId, "A", 19.1],
      );
      assert.equal(await tradeReportCard(db, "paper-1:c1:0:0", END, NOW), null);
    });
    void it("no attribution when Task 023's tie-out fails", async () => {
      await appendEvents(db, vault, [
        fee("c9", "buy", -0.75, { venueTime: T0 + 5, venueRecordId: "orphan" }),
      ]);
      const r = await attributeAt(db, "all", "paper", null, END, NOW);
      assert.deepEqual(
        [r.produced, r.produced ? "" : r.reason],
        [
          false,
          "Task 023's tie-out fails for paper-1 (difference -0.75): attribution is not produced",
        ],
      );
    });
  },
);
