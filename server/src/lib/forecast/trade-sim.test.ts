import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "./fixture.ts";
import { curveFill, DEFAULT_SIM, simulateTrades } from "./trade-sim.ts";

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
    // Task 094: fee = 25 × 70 bps × (1 − 0.5) = 0.0875 USDC on the gross input; net 24.9125;
    // s = net / depth = 0.0049825; average fill 0.5 × (1 + 2s) = 0.50498 → 5050 bps;
    // contracts = 24.9125 / 0.50498 = 49.333; all-in cost 25 / 49.333 = 0.50676 → 5068 bps.
    assert.ok(Math.abs(win.feeUsdc - 0.0875) < 1e-6);
    assert.equal(win.fillBps, 5050);
    assert.equal(win.costBps, 5068);
    assert.ok(Math.abs((win.pnlUsdc ?? 0) - 24.333) < 0.001);
    assert.equal(trades[1]?.side, "other");
    assert.equal(trades[1]?.pnlUsdc, -25);
    assert.equal(report.stakedUsdc, 50);
    assert.ok(Math.abs(report.pnlUsdc - -0.67) < 0.01);
    assert.equal(report.meanEdgeBps, 7000 - 5068);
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
    // contracts ≈ 49.333 → 24.67 back on 25 staked
    assert.ok(Math.abs((trades[0]?.pnlUsdc ?? 0) - -0.333) < 0.001);
  });

  void it("nothing to trade → zero trades, null ROI, no drawdown", () => {
    const { report } = simulateTrades([]);
    assert.equal(report.trades, 0);
    assert.equal(report.roi, null);
    assert.equal(report.maxDrawdownUsdc, 0);
  });
});

void describe("curveFill (Task 094, roadmap P1.4)", () => {
  void it("a vanishing stake fills at the pool price and buys net / p contracts", () => {
    const f = curveFill(0.01, 5000, 1_000_000);
    assert.equal(f.avgFillBps, 5000);
    assert.equal(f.endPriceBps, 5000);
    assert.ok(Math.abs(f.contracts - 0.02) < 1e-6);
  });

  void it("impact scales with the stake's share of depth and with the price: p·(1 + 2s) on average, p·(1 + 2s)² at the end", () => {
    // 10% of depth at p = 0.5: average 0.5 × 1.2 = 0.60, end 0.5 × 1.44 = 0.72.
    assert.deepEqual(curveFill(500, 5000, 5000), {
      avgFillBps: 6000,
      endPriceBps: 7200,
      contracts: 500 / 0.6,
    });
    // The same share at p = 0.25 moves half as far in probability points: average 0.30.
    assert.equal(curveFill(500, 2500, 5000).avgFillBps, 3000);
    // The old flat charge (0.5 × stake / depth = 500 bps here) understated p = 0.5 by half.
    assert.ok(curveFill(500, 5000, 5000).avgFillBps - 5000 === 1000);
  });

  void it("contracts × average fill equals the net input, and the end price never exceeds 1", () => {
    const f = curveFill(2_000, 9_000, 5_000);
    assert.ok(Math.abs(f.contracts * (f.avgFillBps / 10_000) - 2_000) < 2_000 * 1e-4);
    assert.equal(f.endPriceBps, 10_000);
  });
});
