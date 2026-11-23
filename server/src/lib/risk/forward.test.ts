import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forwardRisk, forwardTable, type ForwardInput } from "./forward.ts";

const input = (over: Partial<ForwardInput> = {}): ForwardInput => ({
  equity: 1000,
  peakEquity: 1000,
  floorUsd: null,
  weeks: 1,
  positions: [],
  activity: { perWeek: 0, mid: 0.5, costPerContract: 0.01, believedP: 0.6 },
  kellyFraction: 0.25,
  maxPctPerPosition: 0.02,
  sameWeekRho: 0,
  responses: [],
  stress: "base",
  highCostMultiplier: 2,
  simulations: 20_000,
  seed: 1,
  levels: [0.1, 0.2, 0.3],
  ...over,
});

void describe("forward drawdown risk (Task 026)", () => {
  void it("a small case with a known answer: one position of 100 at even odds loses 10% half the time", () => {
    const r = forwardRisk(input({ positions: [{ stake: 100, contracts: 200, p: 0.5 }] }));
    assert.ok(
      Math.abs((r.byLevel[0]?.probability ?? 0) - 0.5) < 0.015,
      String(r.byLevel[0]?.probability),
    );
    assert.deepEqual([r.byLevel[1]?.probability, r.byLevel[2]?.probability], [0, 0]);
    assert.ok(Math.abs(r.expectedMaxDrawdown - 0.05) < 0.002);
    // a floor of 950 is crossed exactly when the position loses
    const floor = forwardRisk(
      input({ positions: [{ stake: 100, contracts: 200, p: 0.5 }], floorUsd: 950 }),
    );
    assert.ok(Math.abs((floor.probabilityBelowFloor ?? 0) - 0.5) < 0.015);
    assert.equal(r.probabilityBelowFloor, null);
  });
  void it("today's drawdown carries in, and the same seed gives the same figures", () => {
    const r = forwardRisk(input({ equity: 850, peakEquity: 1000 }));
    assert.deepEqual(
      [r.byLevel.map((l) => l.probability), r.expectedMaxDrawdown],
      [[1, 0, 0], 0.15],
    );
    assert.deepEqual(
      forwardRisk(
        input({
          weeks: 10,
          activity: { perWeek: 5, mid: 0.5, costPerContract: 0.01, believedP: 0.6 },
        }),
      ),
      forwardRisk(
        input({
          weeks: 10,
          activity: { perWeek: 5, mid: 0.5, costPerContract: 0.01, believedP: 0.6 },
        }),
      ),
    );
  });
  void it("no edge: the same sizes with the true probability at the mid show the drawdowns of costs and luck alone, deeper than the base", () => {
    const busy = {
      weeks: 12,
      activity: { perWeek: 8, mid: 0.5, costPerContract: 0.01, believedP: 0.6 },
      simulations: 4000,
    };
    const t = forwardTable(input(busy), [0.25, 0.5]);
    const of = (stress: string, kf: number) =>
      t.find((x) => x.stress === stress && x.kellyFraction === kf);
    assert.ok(
      (of("no_edge", 0.25)?.expectedMaxDrawdown ?? 0) >
        (of("base", 0.25)?.expectedMaxDrawdown ?? 1),
    );
    assert.ok(
      (of("no_edge", 0.25)?.medianFinalEquity ?? 1e9) < 1000 &&
        (of("base", 0.25)?.medianFinalEquity ?? 0) > 1000,
    );
    assert.ok(
      (of("high_costs", 0.25)?.expectedMaxDrawdown ?? 0) >
        (of("base", 0.25)?.expectedMaxDrawdown ?? 1),
    );
    // a higher Kelly fraction buys more return with deeper drawdowns: the trade-off
    assert.ok(
      (of("base", 0.5)?.expectedMaxDrawdown ?? 0) >= (of("base", 0.25)?.expectedMaxDrawdown ?? 1),
    );
    assert.equal(t.length, 6);
  });
  void it("drawdown responses inside the season: stopping new trades at a level caps how deep later trades can take it", () => {
    const busy = {
      weeks: 12,
      stress: "no_edge" as const,
      kellyFraction: 1,
      maxPctPerPosition: 0.2,
      activity: { perWeek: 6, mid: 0.5, costPerContract: 0.02, believedP: 0.7 },
      simulations: 3000,
    };
    const free = forwardRisk(input(busy));
    const stopped = forwardRisk(
      input({ ...busy, responses: [{ level: 0.2, response: "stop_actionable" }] }),
    );
    assert.ok(stopped.expectedMaxDrawdown < free.expectedMaxDrawdown);
    assert.ok((stopped.byLevel[2]?.probability ?? 1) < (free.byLevel[2]?.probability ?? 0));
  });
});
