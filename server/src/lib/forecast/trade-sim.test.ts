import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "./fixture.ts";
import { DEFAULT_SIM, simulateTrades } from "./trade-sim.ts";

const t = (iso: string) => new Date(iso);

void describe("simulateTrades (Task 083, Phase 3)", () => {
  void it("trades only on executable pool quotes with depth and a post-fee edge, and says what it skipped", () => {
    const { report, trades } = simulateTrades([
      // Book only: never executable.
      rec({
        id: "book",
        agentBps: 7000,
        referenceBookBps: 5000,
        referencePoolBps: null,
        liquidityUsdc: 5000,
        outcome: 1,
      }),
      // Thin pool.
      rec({ id: "thin", agentBps: 7000, referencePoolBps: 5000, liquidityUsdc: 100, outcome: 1 }),
      // No edge after fee.
      rec({ id: "flat", agentBps: 5200, referencePoolBps: 5000, liquidityUsdc: 5000, outcome: 1 }),
      // Unsettled.
      rec({
        id: "open",
        agentBps: 7000,
        referencePoolBps: 5000,
        liquidityUsdc: 5000,
        outcome: null,
      }),
      // A fill: own side, 70 vs 50, depth 5000, won.
      rec({
        id: "win",
        agentBps: 7000,
        referencePoolBps: 5000,
        liquidityUsdc: 5000,
        outcome: 1,
        eventStartsAt: t("2026-11-01T18:00:00Z"),
      }),
      // The other side: agent 30 vs pool 50 → other side 70 vs 50, lost (own side won).
      rec({
        id: "loss",
        agentBps: 3000,
        referencePoolBps: 5000,
        liquidityUsdc: 5000,
        outcome: 1,
        eventStartsAt: t("2026-11-01T21:00:00Z"),
      }),
    ]);
    assert.deepEqual(report.skipped, {
      noPoolQuote: 1,
      thinOrUnknownDepth: 1,
      noEdge: 1,
      unsettled: 1,
    });
    assert.equal(report.trades, 2);
    assert.equal(report.decided, 2);
    assert.equal(report.wins, 1);
    const win = trades[0];
    assert.ok(win);
    assert.equal(win.side, "own");
    // impact = 25/5000 × 0.5 × 10000 = 25 bps → fill 5025; fee = 70 × (1 − 0.5025) ≈ 35 bps → 0.087 USDC
    assert.equal(win.fillBps, 5025);
    assert.ok(Math.abs(win.feeUsdc - 0.0875) < 1e-3);
    // contracts = (25 − 0.0875) / 0.5025 = 49.577…; pnl = 24.577…
    assert.ok(Math.abs((win.pnlUsdc ?? 0) - 24.577) < 0.01);
    assert.equal(trades[1]?.side, "other");
    assert.equal(trades[1]?.pnlUsdc, -25);
    assert.equal(report.stakedUsdc, 50);
    assert.ok(Math.abs(report.pnlUsdc - -0.42) < 0.01);
    assert.ok(report.roi !== null && report.roi < 0);
    assert.equal(report.maxDrawdownUsdc, 25);
    assert.match(report.disclaimer, /no trade here was executed/);
    assert.deepEqual(report.assumptions, DEFAULT_SIM);
  });

  void it("a void settles at 0.50 per token", () => {
    const { trades } = simulateTrades([
      rec({
        id: "void",
        agentBps: 7000,
        referencePoolBps: 5000,
        liquidityUsdc: 5000,
        outcome: null,
        voided: true,
      }),
    ]);
    assert.equal(trades.length, 1);
    assert.equal(trades[0]?.won, null);
    // contracts ≈ 49.577 → 24.79 back on 25 staked
    assert.ok(Math.abs((trades[0]?.pnlUsdc ?? 0) - -0.21) < 0.01);
  });

  void it("nothing to trade → zero trades, null ROI, no drawdown", () => {
    const { report } = simulateTrades([]);
    assert.equal(report.trades, 0);
    assert.equal(report.roi, null);
    assert.equal(report.maxDrawdownUsdc, 0);
  });
});
