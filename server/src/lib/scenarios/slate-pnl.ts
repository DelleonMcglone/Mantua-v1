/**
 * Task 019 — the profit and loss of a set of positions across joint game
 * outcomes. Each game is won by the home or the away team with the game's
 * probability (ties are left out of the joint outcomes: 0.34% of
 * regular-season games); each position pays $1 per contract when its team
 * wins and costs its net effective price. With at most ENUMERATE_UP_TO
 * games every outcome is enumerated exactly; beyond that the outcomes are
 * simulated with a fixed seed.
 *
 * GAMES ARE TREATED AS INDEPENDENT. The result carries a flag saying so;
 * correlation between games is the later portfolio exposure task's, which
 * plugs in here. Positions on both sides of one game are handled: one of
 * them pays in every outcome. Pure.
 */

import { seededRandom } from "../calibration/random.ts";
import { settlePnl } from "../sizing/backtest.ts";
import { slateRisk } from "./slate-risk.ts";

export interface SlatePosition {
  gameId: string;
  /** True when the position pays on the home team. */
  paysOnHome: boolean;
  contracts: number;
  /** Net effective price per contract, and the part a void would not refund. */
  price: number;
  notRefunded: number;
}
export interface SlateGame {
  gameId: string;
  pHome: number;
}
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
 * @param games each game's probability that the home team wins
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
  const pnlOf = (homeWins: readonly boolean[]) =>
    positions.reduce((a, p) => {
      const k = used.findIndex((g) => g.gameId === p.gameId);
      return k < 0 ? a : a + settlePnl(p, p.contracts, homeWins[k] === p.paysOnHome ? 1 : 0, false);
    }, 0);
  /** Outcomes as (P&L, probability weight). */
  const outcomes: { pnl: number; w: number }[] = [];
  const exact = used.length <= ENUMERATE_UP_TO && !forceSimulation;
  if (exact) {
    for (let mask = 0; mask < 2 ** used.length; mask++) {
      const wins = used.map((_, k) => (mask >> k) % 2 === 1);
      outcomes.push({
        pnl: pnlOf(wins),
        w: used.reduce((a, g, k) => a * (wins[k] ? g.pHome : 1 - g.pHome), 1),
      });
    }
  } else {
    const rand = seededRandom(SLATE_SEED);
    for (let n = 0; n < SIMULATIONS; n++)
      outcomes.push({ pnl: pnlOf(used.map((g) => rand() < g.pHome)), w: 1 / SIMULATIONS });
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
    outcomes: exact ? outcomes.length : SIMULATIONS,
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
