/**
 * Task 019 — the profit and loss of a set of positions across joint game
 * outcomes. Each position pays what its contract pays in each outcome of
 * its game, by Task 013's payout probability for that contract (its side,
 * and its tie, overtime and void rules: `slate-outcomes.ts`), and costs its
 * net effective price. With at most ENUMERATE_UP_TO games every outcome is
 * enumerated exactly; beyond that the outcomes are simulated with a fixed
 * seed. A position with no usable spec is valued at its price and listed.
 *
 * Corrected 2026-11-23 (Task 029 finding F4-1): positions were settled
 * with the raw P(home) and ties left out.
 *
 * GAMES ARE TREATED AS INDEPENDENT. The result carries a flag saying so;
 * correlation between games is the later portfolio exposure task's, which
 * plugs in here. Positions on both sides of one game are handled: they
 * share the game's outcome line. Pure.
 */

import { seededRandom } from "../calibration/random.ts";
import { gameSegments, pricedPositions, segmentAt } from "./slate-outcomes.ts";
import type { SlateGame, SlatePosition } from "./slate-outcomes.ts";
import { slateRisk } from "./slate-risk.ts";

export type { SlateGame, SlatePosition } from "./slate-outcomes.ts";
export const ENUMERATE_UP_TO = 12;
export const SIMULATIONS = 20_000;
export const SLATE_SEED = 20261122;
export const BAD_WEEK_PERCENTILE = 0.05;
/** The flag of the independent version, kept for comparison beside the correlated one (Task 024). */
export const INDEPENDENCE_FLAG =
  "Games are treated as independent: this is the comparison version. The correlated version uses the Task 024 correlation model.";
/** How games are correlated in a slate simulation: the model's version and the correlation between two games' home results. */
export interface SlateCorrelation {
  version: number | string;
  rho: (a: string, b: string) => number;
}
const r2 = (x: number): number => Math.round(x * 100) / 100 + 0;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/**
 * @param positions the positions (recommended sizes and positions already held)
 * @param games each game's P(home | decided), turned into each position's payout regions
 * @param forceSimulation simulate even a small slate (tests compare the two methods)
 * @param correlation the Task 024 correlation model to draw correlated games from; null for the independent version only
 */
export function slatePnl(
  positions: readonly SlatePosition[],
  games: readonly SlateGame[],
  forceSimulation = false,
  correlation: SlateCorrelation | null = null,
) {
  const used = games.filter((g) => positions.some((p) => p.gameId === g.gameId));
  const segs = used.map((g) => gameSegments(positions, g));
  /** Outcomes as (P&L, probability weight). */
  let outcomes: { pnl: number; w: number }[] = [{ pnl: 0, w: 1 }];
  const exact = used.length <= ENUMERATE_UP_TO && !forceSimulation;
  if (exact) {
    // game by game, merging outcomes with the same P&L (to the cent): the distribution is exact
    for (const s of segs) {
      const next = new Map<number, { pnl: number; w: number }>();
      for (const o of outcomes)
        for (const x of s) {
          const pnl = o.pnl + x.pnl;
          const key = Math.round(pnl * 100);
          const e = next.get(key);
          if (e) e.w += o.w * x.width;
          else next.set(key, { pnl: key / 100, w: o.w * x.width });
        }
      outcomes = [...next.values()];
    }
  } else {
    const rand = seededRandom(SLATE_SEED);
    outcomes = [];
    for (let n = 0; n < SIMULATIONS; n++)
      outcomes.push({
        pnl: segs.reduce((a, s) => a + segmentAt(s, rand()).pnl, 0),
        w: 1 / SIMULATIONS,
      });
  }
  outcomes.sort((a, b) => a.pnl - b.pnl);
  const percentile = (q: number): number => {
    let acc = 0;
    for (const o of outcomes) {
      acc += o.w;
      if (acc >= q - 1e-12) return o.pnl;
    }
    return outcomes.at(-1)?.pnl ?? 0;
  };
  return {
    method: exact ? ("enumerated" as const) : ("simulated" as const),
    games: used.length,
    positions: positions.length,
    outcomes: exact ? segs.reduce((a, x) => a * x.length, 1) : SIMULATIONS,
    /** Positions valued at their price: no payout probability could be computed for them. */
    valuedAtPrice: pricedPositions(positions, used),
    expectedPnl: r2(outcomes.reduce((a, o) => a + o.pnl * o.w, 0)),
    probabilityOfLoss: r4(outcomes.filter((o) => o.pnl < 0).reduce((a, o) => a + o.w, 0)),
    worstCase: r2(outcomes.at(0)?.pnl ?? 0),
    badWeek: r2(percentile(BAD_WEEK_PERCENTILE)),
    median: r2(percentile(0.5)),
    best: r2(outcomes.at(-1)?.pnl ?? 0),
    flags: correlation
      ? [
          `Games are drawn with correlation model version ${String(correlation.version)} (Task 024); the figures above are the independent comparison.`,
        ]
      : [INDEPENDENCE_FLAG],
    /** With correlated games, when a correlation model is given; the fields above stay the independent comparison. */
    correlated: correlation
      ? { modelVersion: correlation.version, ...slateRisk(positions, games, correlation.rho) }
      : null,
  };
}

/**
 * The slate under the standard slate-level scenarios, with the positions
 * held fixed at their base sizes.
 * @param positions the positions
 * @param games each game's probability under the model
 * @param marketPHome game id → the market's P(home), for "the model is wrong on every game"
 * @param correlation the Task 024 correlation model; null gives the independent version only
 */
export function slateScenarios(
  positions: readonly SlatePosition[],
  games: readonly SlateGame[],
  marketPHome: Readonly<Record<string, number>>,
  correlation: SlateCorrelation | null = null,
) {
  const run = (ps: readonly SlatePosition[], gs: readonly SlateGame[]) =>
    slatePnl(ps, gs, false, correlation);
  const atMarket = games.map((g) => ({ ...g, pHome: marketPHome[g.gameId] ?? g.pHome }));
  const worse = positions.map((p) => ({ ...p, price: Math.min(p.price + 0.03, 0.999) }));
  return [
    { id: "base", note: "each game at the model's probability", ...run(positions, games) },
    {
      id: "model-wrong-on-every-game",
      note: "every game at the market's probability: zero edge everywhere",
      ...run(positions, atMarket),
    },
    { id: "all-prices-plus-3c", note: "every position filled 3¢ worse", ...run(worse, games) },
  ];
}
