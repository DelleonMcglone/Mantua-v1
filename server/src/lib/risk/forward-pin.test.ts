/**
 * Stage 2 gate fix F3-1 (2026-11-23) — the forward simulation's output,
 * pinned for seeded cases. The figures were recorded from forward.ts
 * before it moved its Kelly stake and settlement payoff onto
 * sizing/kelly.ts and sizing/backtest.ts; the move changed none of them.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forwardTable } from "./forward.ts";

const CASE = {
  equity: 1000,
  peakEquity: 1100,
  floorUsd: 900,
  weeks: 8,
  positions: [
    { stake: 40, contracts: 70, p: 0.6 },
    { stake: 25, contracts: 60, p: 0.45 },
  ],
  activity: { perWeek: 4.5, mid: 0.48, costPerContract: 0.015, believedP: 0.58 },
  maxPctPerPosition: 0.03,
  sameWeekRho: 0.2,
  responses: [
    { level: 0.1, response: "reduce_kelly" as const, kellyMultiplier: 0.5 },
    { level: 0.25, response: "stop_actionable" as const },
  ],
  highCostMultiplier: 2,
  simulations: 3000,
  seed: 20261123,
  levels: [0.1, 0.2, 0.3],
};

type Row = [string, number, number[], number, number | null, number];
const rows = (t: ReturnType<typeof forwardTable>): Row[] =>
  t.map((r) => [
    r.stress,
    r.kellyFraction,
    r.byLevel.map((l) => l.probability),
    r.expectedMaxDrawdown,
    r.probabilityBelowFloor,
    r.medianFinalEquity,
  ]);

void describe("forward simulation output, pinned (fix F3-1)", () => {
  void it("the per-position cap binds: every stress case at three Kelly fractions", () => {
    assert.deepEqual(rows(forwardTable(CASE, [0.25, 0.5, 1])), [
      ["base", 0.25, [0.7197, 0.262, 0.0063], 0.1579, 0.273, 1149.28],
      ["base", 0.5, [0.7253, 0.298, 0.0243], 0.164, 0.304, 1180.02],
      ["base", 1, [0.7253, 0.298, 0.0243], 0.164, 0.304, 1180.02],
      ["no_edge", 0.25, [0.906, 0.5563, 0.0337], 0.205, 0.5677, 928.05],
      ["no_edge", 0.5, [0.9057, 0.5913, 0.0827], 0.2147, 0.584, 919.06],
      ["no_edge", 1, [0.9057, 0.5913, 0.0827], 0.2147, 0.584, 919.06],
      ["high_costs", 0.25, [0.7317, 0.2603, 0.005], 0.1597, 0.2943, 1094.39],
      ["high_costs", 0.5, [0.7153, 0.336, 0.0277], 0.1676, 0.33, 1142.4],
      ["high_costs", 1, [0.7153, 0.336, 0.0277], 0.1676, 0.33, 1142.4],
    ]);
  });
  void it("the Kelly stake binds: a looser cap, another seed", () => {
    const t = forwardTable({ ...CASE, maxPctPerPosition: 0.2, seed: 7 }, [0.1, 0.25]);
    assert.deepEqual(rows(t), [
      ["base", 0.1, [0.5693, 0.0747, 0], 0.1272, 0.12, 1078.37],
      ["base", 0.25, [0.812, 0.4413, 0.042], 0.1841, 0.362, 1135.33],
      ["no_edge", 0.1, [0.7803, 0.18, 0], 0.152, 0.2657, 963.16],
      ["no_edge", 0.25, [0.9463, 0.6997, 0.0817], 0.2261, 0.6243, 896.94],
      ["high_costs", 0.1, [0.567, 0.0597, 0], 0.1244, 0.1013, 1048.06],
      ["high_costs", 0.25, [0.82, 0.33, 0.0123], 0.1712, 0.3483, 1077.27],
    ]);
  });
});
