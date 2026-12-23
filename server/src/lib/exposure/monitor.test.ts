import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import type { DB } from "../../db/client.ts";
import * as schema from "../../db/schema/index.ts";
import { buy, ev, fee, PAPER, T0 } from "../ledger/ledger-fake.ts";
import { appendEvents, createAccount } from "../ledger/store.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { limitUsage } from "./allocation.ts";
import { AS_OF, LIMITS, PORTFOLIO } from "./exposure-fake.ts";
import { getExposure, getPortfolioRisk } from "./get-exposure.ts";
import { exposureAlertsOf } from "./monitor.ts";
import { portfolioRisk } from "./risk.ts";
import { exposureSettingsAt, readExposureSettings } from "./settings.ts";
import { exposureAlerts, preKickoffWeek, storeSnapshot } from "./snapshots.ts";
import { testWipe } from "../test-wipe.ts";

const base = exposureSettingsAt(readExposureSettings(), AS_OF);
const risk = (budget: number | null) =>
  portfolioRisk(PORTFOLIO, {
    model: null,
    games: new Map(),
    pHome: new Map(),
    rules: new Map(),
    settings: { ...base, weeklyRiskBudgetPct: budget },
    capitalUsd: 10_000,
  });

void describe("exposure alerts (Task 024)", () => {
  const use = limitUsage(10_000, PORTFOLIO, LIMITS, AS_OF, base.warnLevel);
  void it("a limit past its warning level warns, a breach is critical, and each names its positions", () => {
    const alerts = exposureAlertsOf(PORTFOLIO, use, risk(null), base);
    const breach = alerts.find((a) => a.id === "exposure-limit-breached");
    assert.deepEqual([breach?.severity, breach?.contracts], ["critical", ["buf"]]);
    assert.match(breach?.title ?? "", /^maximum per position \(buf\) is breached$/);
    assert.match(
      breach?.detail ?? "",
      /204 of 200 dollars used \(102%\)\. Nothing is ordered or rebalanced\.$/,
    );
    const warn = alerts.find((a) => a.id === "exposure-limit-warning");
    assert.deepEqual([warn?.severity, warn?.contracts], ["warn", ["buf", "mia"]]);
  });
  void it("concentration past a documented threshold alerts; unattributed is not a factor; no threshold, no alert", () => {
    const alerts = exposureAlertsOf(PORTFOLIO, use, risk(null), base);
    // 62% of capital on the quarterback factor (threshold 50%)
    const factor = alerts.find((a) => a.id === "exposure-concentration-factor");
    assert.match(
      factor?.title ?? "",
      /^62% of capital in positions rests on one factor: quarterback$/,
    );
    assert.deepEqual(factor?.contracts, ["buf", "phi-12"]);
    // PHI holds 240 of 489 (49.1%) and BUF 204 (41.7%): both over the 40% team threshold; MIA (9.2%) is not
    assert.deepEqual(
      alerts.filter((a) => a.id === "exposure-concentration-team").map((a) => a.contracts),
      [["phi-12", "phi-13"], ["buf"]],
    );
    assert.equal(
      alerts.some(
        (a) =>
          /unattributed/.test(a.title) ||
          a.id === "exposure-concentration-signal" ||
          a.id === "exposure-concentration-venue",
      ),
      false,
    );
    const loose = exposureAlertsOf(PORTFOLIO, [], risk(null), {
      ...base,
      concentration: { factor: null, signal: null, team: null, venue: null },
    });
    assert.deepEqual(loose, []);
  });
  void it("correlated bad-week loss over the weekly budget is critical, with the games that add most", () => {
    assert.equal(
      exposureAlertsOf(PORTFOLIO, [], risk(0.05), base).some(
        (a) => a.id === "exposure-weekly-budget",
      ),
      false,
    );
    const over = exposureAlertsOf(PORTFOLIO, [], risk(0.03), base).find(
      (a) => a.id === "exposure-weekly-budget",
    );
    assert.ok(over);
    assert.equal(over.severity, "critical");
    assert.match(
      over.detail,
      /^Bad-week loss 389 against a budget of 300 dollars \(correlation model independent\)\. The games adding most: /,
    );
  });
});

const url = process.env["VENUE_TEST_DATABASE_URL"];
const vault = vaultFrom(Buffer.alloc(32, 5).toString("base64"));
const WIPE = testWipe([
  "ledger_events",
  "portfolio_accounts",
  "portfolio_fx_rates",
  "reconciliation_runs",
  "reconciliation_issues",
  "portfolio_audit_log",
  "pnl_records",
  "exposure_snapshots",
]);

void describe(
  "exposure from stored data (Task 024)",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    const pool = new pg.Pool({ connectionString: url });
    const db: DB = drizzle({ client: pool, schema });
    let lock: pg.PoolClient | null = null;
    const NOW = T0 + 500 * 3_600_000;
    before(async () => {
      lock = await pool.connect();
      await lock.query("select pg_advisory_lock(12012)");
      await db.execute(WIPE);
      await createAccount(db, vault, PAPER);
      await appendEvents(db, vault, [
        ev({ type: "deposit", amount: 1000, venueTime: T0 }),
        buy("c1", 100, 0.5, { venueTime: T0 + 1 }),
        fee("c1", "buy", -0.5, { venueTime: T0 + 2 }),
      ]);
    });
    after(async () => {
      await db.execute(WIPE);
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
      await pool.end();
    });
    void it("get_exposure states its type, time and model version, and recalculates from the ledger", async () => {
      const e = await getExposure(db, "paper", NOW);
      assert.deepEqual(
        [e.accountType, e.asOf, typeof e.correlationModel, e.accounts],
        ["paper", NOW, "number", 1],
      );
      // cash 949.5; the position has no mark, so it counts at its cost of 50.5: equity 1000
      assert.deepEqual(
        [e.capital.equity, e.capital.cash, e.capital.inPositionsAtCost, e.capital.stale],
        [1000, 949.5, 50.5, ["c1"]],
      );
      assert.deepEqual(Object.keys(e.allocation).length, 10);
      assert.deepEqual(
        e.exposure.byFactor.map((f) => f.name),
        ["unattributed"],
      );
      // 50.5 on capital of 1000 is 5.05%: over the 2% per-position limit, which is shown and alerted, not acted on
      const use = e.limits.use.find((l) => l.limit === "maximum per position");
      assert.deepEqual([use?.status, use?.usedUsd, use?.limitUsd], ["breached", 50.5, 20]);
      assert.ok(
        e.alerts.some((a) => a.id === "exposure-limit-breached" && a.contracts.includes("c1")),
      );
      assert.deepEqual((await getExposure(db, "paper", NOW, "venue")).allocation, {
        venue: [{ group: "polymarket", positions: 1, cost: 50.5, exitValue: 50.5, share: 1 }],
      });
      assert.deepEqual(
        [
          (await getExposure(db, "live", NOW)).accounts,
          (await getExposure(db, "paper", T0 - 1)).capital.equity,
        ],
        [0, 0],
      );
    });
    void it("get_portfolio_risk with and without correlation; snapshots are stored once and their alerts reach the operator", async () => {
      const r = await getPortfolioRisk(db, "paper", NOW);
      assert.deepEqual(
        [
          r.accountType,
          typeof r.correlationModel,
          r.positions,
          r.correlated.worstCase,
          r.impliedFromPrice,
        ],
        ["paper", "number", 1, -50.5, ["unmapped"]],
      );
      assert.equal(
        (await getPortfolioRisk(db, "paper", NOW, false)).correlationModel,
        "independent",
      );
      assert.deepEqual(await exposureAlerts(db), []);
      await storeSnapshot(db, await getExposure(db, "paper", NOW), "daily", null);
      const alerts = await exposureAlerts(db);
      assert.ok(
        alerts.some(
          (a) =>
            a.id === "exposure-limit-breached" &&
            a.severity === "critical" &&
            a.title.startsWith("PAPER: "),
        ),
      );
      await assert.rejects(
        db.execute(sql`UPDATE exposure_snapshots SET kind = 'x'`),
        /append-only|Failed query/,
      );
      const week = await preKickoffWeek(db, "paper", NOW);
      assert.ok(week === null || /^\d{4} week \d+$/.test(week));
    });
  },
);
