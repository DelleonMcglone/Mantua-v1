/**
 * Task 026 — forward-looking drawdown risk: the rest of the season
 * simulated, seeded. Each simulated season starts from today's equity and
 * peak; the open positions settle in the first week; each later week adds
 * the expected number of new trades, sized by fractional Kelly on the
 * believed probability (Task 018) and capped by the per-position limit;
 * the trades of one week share a common factor (the same-week
 * correlation, Task 024); and the policy's drawdown responses apply as
 * the season goes (a reduced Kelly fraction; no new trades once calls
 * must be investigated or are stopped).
 *
 * Scenarios (Task 019's stress cases):
 *   base        the believed probability is the true one
 *   no_edge     the true probability is the market mid: what costs and
 *               luck alone do, at the sizes the believed edge gives
 *   high_costs  costs at the high end (a documented multiple)
 *
 * Pure.
 */

import { seededRandom } from "../calibration/random.ts";
import { inverseNormal, normalFrom } from "../scenarios/gaussian.ts";
import { settlePerContract } from "../sizing/backtest.ts";
import { kellyStake } from "../sizing/kelly.ts";
import type { DrawdownResponse } from "./policy.ts";

export type Stress = "base" | "no_edge" | "high_costs";
export interface ForwardInput {
  equity: number;
  peakEquity: number;
  floorUsd: number | null;
  weeks: number;
  /** Open positions: what was paid, the contracts held and the probability they pay. */
  positions: { stake: number; contracts: number; p: number }[];
  /** The expected activity: trades per week, and a typical trade. */
  activity: { perWeek: number; mid: number; costPerContract: number; believedP: number };
  kellyFraction: number;
  maxPctPerPosition: number;
  sameWeekRho: number;
  responses: DrawdownResponse[];
  stress: Stress;
  highCostMultiplier: number;
  simulations: number;
  seed: number;
  levels: number[];
}
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/** The responses in force at a drawdown: the Kelly multiplier, and whether new trades stop. */
function respond(rs: readonly DrawdownResponse[], dd: number) {
  const on = rs.filter((r) => dd >= r.level - 1e-12);
  return {
    multiplier: Math.min(
      1,
      ...on.filter((r) => r.response === "reduce_kelly").map((r) => r.kellyMultiplier ?? 1),
    ),
    stop: on.some((r) => r.response !== "reduce_kelly"),
  };
}

/** @param i the starting point, the assumptions and the scenario */
export function forwardRisk(i: ForwardInput) {
  const rand = seededRandom(i.seed);
  const normal = normalFrom(rand);
  const a = i.activity;
  const cost =
    i.stress === "high_costs" ? a.costPerContract * i.highCostMultiplier : a.costPerContract;
  const price = Math.min(a.mid + cost, 0.99);
  const trueP = i.stress === "no_edge" ? a.mid : a.believedP;
  const fullKelly = kellyStake({ p: a.believedP, c: price, pVoid: 0, notRefunded: 0 });
  /** What a contract bought at this price makes, on the shared settlement rule (Task 018). */
  const settle = (paid: number, won: boolean) =>
    settlePerContract({ price: paid, notRefunded: 0 }, won ? 1 : 0, false);
  const maxDd: number[] = [];
  let floorHits = 0;
  const finals: number[] = [];
  for (let s = 0; s < i.simulations; s += 1) {
    let [e, peak, worst] = [
      i.equity,
      Math.max(i.peakEquity, i.equity),
      1 - i.equity / Math.max(i.peakEquity, i.equity),
    ];
    let hit = i.floorUsd !== null && e < i.floorUsd;
    for (let w = 0; w < i.weeks; w += 1) {
      const g = normal();
      const draw = (p: number) =>
        Math.sqrt(i.sameWeekRho) * g + Math.sqrt(1 - i.sameWeekRho) * normal() < inverseNormal(p);
      let pnl = 0;
      if (w === 0)
        for (const p of i.positions) pnl += settle(p.stake / p.contracts, draw(p.p)) * p.contracts;
      const r = respond(i.responses, 1 - e / peak);
      const n = Math.floor(a.perWeek) + (rand() < a.perWeek % 1 ? 1 : 0);
      const stake = r.stop
        ? 0
        : Math.min(fullKelly * i.kellyFraction * r.multiplier * e, i.maxPctPerPosition * e);
      for (let k = 0; k < n && stake > 0; k += 1)
        pnl += settle(price, draw(trueP)) * (stake / price);
      e += pnl;
      peak = Math.max(peak, e);
      worst = Math.max(worst, 1 - e / peak);
      if (i.floorUsd !== null && e < i.floorUsd) hit = true;
    }
    maxDd.push(worst);
    finals.push(e);
    if (hit) floorHits += 1;
  }
  finals.sort((x, y) => x - y);
  return {
    stress: i.stress,
    kellyFraction: i.kellyFraction,
    simulations: i.simulations,
    /** The probability that the deepest drawdown by season end reaches each level. */
    byLevel: i.levels.map((l) => ({
      level: l,
      probability: r4(maxDd.filter((d) => d >= l - 1e-12).length / i.simulations),
    })),
    expectedMaxDrawdown: r4(maxDd.reduce((x, d) => x + d, 0) / i.simulations),
    probabilityBelowFloor: i.floorUsd === null ? null : r4(floorHits / i.simulations),
    medianFinalEquity: Math.round((finals[Math.floor(finals.length / 2)] ?? i.equity) * 100) / 100,
  };
}

/** Every stress case at every Kelly fraction to compare. */
export function forwardTable(
  i: Omit<ForwardInput, "stress" | "kellyFraction">,
  kellyFractions: readonly number[],
) {
  return (["base", "no_edge", "high_costs"] as const).flatMap((stress) =>
    kellyFractions.map((kellyFraction) => forwardRisk({ ...i, stress, kellyFraction })),
  );
}
