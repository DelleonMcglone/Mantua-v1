import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { buy, ev, fee, PAPER, sell, T0 } from "../ledger/ledger-fake.ts";
import { appendEvents, createAccount } from "../ledger/store.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { riskAlertsOf } from "./alerts.ts";
import { readPolicy } from "./policy.ts";
import { renderReport } from "./render.ts";
import { portfolioReport } from "./report-read.ts";
import { riskAlerts, storeRiskStatus } from "./snapshots.ts";
import { riskStatus } from "./status.ts";
import { testWipe } from "../test-wipe.ts";

const v2 = readPolicy().versions.find((v) => v.version === 2);
assert.ok(v2);
const status = (dd: number, loss = 0) =>
  riskStatus({
    accounts: 1,
    equity: 10_000,
    limits: { ...v2.limits, policyVersion: 2 },
    positionLimits: [],
    capitalBy: { factor: [], signal: [], venue: [], settlementSource: [] },
    losses: {
      day: { pnl: loss, startEquity: 10_000 },
      week: { pnl: 0, startEquity: 10_000 },
      season: { pnl: 0, startEquity: 10_000 },
    },
    drawdownPct: dd,
  });

void describe("risk policy alerts (Task 026)", () => {
  void it("a new drawdown level and a response turning on, then off; warnings and breaches with their positions", () => {
    const on = riskAlertsOf("paper", status(-0.05), status(-0.12));
    assert.deepEqual(
      on.map((a) => [a.id, a.severity]),
      [
        ["risk-drawdown-level", "critical"],
        ["risk-response-on", "warn"],
      ],
    );
    assert.match(on.at(0)?.title ?? "", /^PAPER: the drawdown moved from the none level to 10%$/);
    const off = riskAlertsOf("paper", status(-0.12), status(-0.02));
    assert.deepEqual(
      off.map((a) => [a.id, a.severity]),
      [
        ["risk-drawdown-level", "info"],
        ["risk-response-off", "info"],
      ],
    );
    // a deeper drawdown inside the same level is not a new alert
    assert.deepEqual(riskAlertsOf("paper", status(-0.12), status(-0.15)), []);
    const breach = riskAlertsOf("paper", null, status(0, -400));
    assert.deepEqual(
      breach.map((a) => [a.id, a.severity]),
      [
        ["risk-limit-breached", "critical"],
        ["risk-response-on", "warn"],
      ],
    );
    assert.match(breach.at(0)?.detail ?? "", /No exit or trade is forced\.$/);
  });
});

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 11).toString("base64"));
const WIPE = testWipe([
  "ledger_events",
  "portfolio_accounts",
  "portfolio_fx_rates",
  "reconciliation_runs",
  "reconciliation_issues",
  "portfolio_audit_log",
  "pnl_records",
  "exposure_snapshots",
  "risk_status_snapshots",
  "trade_calls",
]);
const DAY = 86_400_000;
const NOW = Date.parse("2026-12-01T00:00:00Z");

void describe(
  "portfolio reports from stored data (Task 026)",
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
      // 1000 in; a position bought and sold at a 150 loss on the second day: a 15% drawdown
      await appendEvents(db, vault, [
        ev({ type: "deposit", amount: 1000, venueTime: T0 + 1 }),
        buy("c1", 300, 0.5, { venueTime: T0 + DAY + 1 }),
        sell("c1", 300, 0, { venueTime: T0 + DAY + 2 }),
      ]);
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });
    void it("a daily report: equity and P&L, the drawdown, the response it turns on, and FINAL when everything ties out", async () => {
      const asOf = T0 + 3 * DAY;
      const r = await portfolioReport(db, "paper", "daily", asOf, NOW);
      assert.deepEqual(
        [r.accountType, r.kind, r.final, r.incomplete],
        ["paper", "daily", true, []],
      );
      // 1000 − 150 = 850: 15% down from the peak, and past the 6% the week allows of the 1000 it opened with
      assert.deepEqual(
        [
          r.risk.drawdown.currentPct,
          r.risk.drawdown.level,
          r.risk.responses.map((x) => x.response),
        ],
        [0.15, 0.1, ["reduce_kelly", "stop_actionable"]],
      );
      assert.equal(r.risk.drawdownHistory.max?.depthPct, -0.15);
      const md = renderReport(r, "test-run");
      assert.match(md, /^# PAPER portfolio report \(daily\)/);
      assert.match(md, /\*\*FINAL\.\*\*/);
      assert.match(md, /Run test-run\. Risk policy version 2/);
      assert.match(md, /Responses on: reduce_kelly \(drawdown 15% passed the 10% level\)/);
      // the status is recorded, and the next snapshot alerts on what changed
      await storeRiskStatus(db, "paper", asOf, r.risk);
      assert.ok((await riskAlerts(db)).every((a) => a.id !== "risk-drawdown-level"));
    });
    void it("a weekly report carries attribution and forward risk; a report whose tie-out fails is INCOMPLETE, never final", async () => {
      const w = await portfolioReport(db, "paper", "weekly", T0 + 3 * DAY, NOW);
      assert.ok(w.weekly);
      assert.equal(w.weekly.attribution.produced, true);
      assert.ok(
        w.weekly.forward.table.length === 9 &&
          w.weekly.forward.table.every((x) => x.simulations > 0),
      );
      // a fee the P&L cannot place, inside the day the report covers
      await appendEvents(db, vault, [
        fee("c9", "buy", -0.75, { venueTime: T0 + 3 * DAY - 1_000, venueRecordId: "orphan" }),
      ]);
      const bad = await portfolioReport(db, "paper", "daily", T0 + 3 * DAY, NOW);
      assert.equal(bad.final, false);
      assert.match(bad.incomplete.join(), /paper-1: Task 023's tie-out fails by -0\.75/);
      assert.match(
        renderReport(bad, "test-run"),
        /\*\*INCOMPLETE\.\*\* paper-1: Task 023's tie-out fails by -0\.75/,
      );
      const none = await portfolioReport(db, "live", "daily", T0 + 3 * DAY, NOW);
      assert.deepEqual([none.final, none.accountType], [false, "live"]);
    });
  },
);
