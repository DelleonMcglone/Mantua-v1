/**
 * Price-gap test — the outcome measures and the verdict (pre-registration,
 * sections 6 and 7). Pure.
 *
 * Per contract, as Task 014's backtest defines them: stake = average fill
 * + charged, profit = settlement payout − stake. The primary measure is
 * the mean over trades of profit ÷ stake (every trade carries the same
 * dollars), with the shared seeded bootstrap that resamples games. There
 * is at most one trade per game at a decision time, so a trade is a game.
 */

import { bootstrapMeanCi, type MeanCi } from "../calibration/bootstrap.ts";
import {
  FINAL_READING_TRADES,
  FIRST_READING_TRADES,
  RESAMPLES,
  SEED,
  SIZE_CONTRACTS,
} from "./plan.ts";
import { pickTrade, type GameAtDecision, type Team } from "./rule.ts";

export interface Trade {
  gameId: string;
  team: Team;
  contractId: string;
  netEdge: number;
  stake: number;
  profit: number;
  /** Profit ÷ stake: net profit per dollar staked. */
  perDollar: number;
  /** Closing consensus payout probability − stake, or null without a closing consensus. */
  closingLineValue: number | null;
  /** The venue's closing mid − the average fill, or null without a fresh book at kickoff. */
  venueClose: number | null;
  capacity: number;
  topMoved: boolean;
}

/**
 * The trades the rule makes at a threshold, with their outcomes.
 * @param games every settled game at one decision time
 * @param threshold net edge per contract
 */
export function tradesAt(games: readonly GameAtDecision[], threshold: number): Trade[] {
  return games.flatMap((g) => {
    const s = pickTrade(g, threshold);
    if (s === null) return [];
    const f = s.eval;
    const stake = f.averageFill + f.charged;
    const profit = s.settlementPayout - stake;
    return [
      {
        gameId: g.gameId,
        team: s.team,
        contractId: s.contractId,
        netEdge: f.netEdge,
        stake,
        profit,
        perDollar: profit / stake,
        closingLineValue:
          s.closingPayoutProbability === null ? null : s.closingPayoutProbability - stake,
        venueClose: s.venueCloseMid === null ? null : s.venueCloseMid - f.averageFill,
        capacity: f.capacity,
        topMoved: s.topMoved,
      },
    ];
  });
}

export interface Measure {
  n: number;
  mean: number | null;
  /** The 95% percentile bootstrap interval over games, or null with no trades. */
  ci95: { lo: number; hi: number } | null;
}

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

function measure(xs: readonly number[]): Measure {
  const ci: MeanCi | null = bootstrapMeanCi(xs, { seed: SEED, resamples: RESAMPLES });
  return ci === null
    ? { n: 0, mean: null, ci95: null }
    : { n: xs.length, mean: r4(ci.mean), ci95: { lo: r4(ci.lo), hi: r4(ci.hi) } };
}

const present = (xs: readonly (number | null)[]): number[] =>
  xs.filter((x): x is number => x !== null);
const sum = (xs: readonly number[]): number => xs.reduce((a, x) => a + x, 0);

export interface Summary {
  threshold: number;
  trades: number;
  /** Primary: mean net profit per dollar staked. */
  perDollar: Measure;
  closingLineValue: Measure;
  venueClose: Measure;
  /** Total profit ÷ total stake at the fixed size on every trade. */
  pooledPerDollar: number | null;
  /** Share of trades whose payout exceeded the stake. */
  paidShare: number | null;
  meanNetEdge: number | null;
  /** Summed Task 017 central capacity, contracts. */
  capacityContracts: number;
  /** Dollars staked at the fixed size on every trade. */
  stakedUsd: number;
  /** The primary measure without the trades whose top of book had moved since the stored book. */
  perDollarBookCurrent: Measure;
  topMovedTrades: number;
}

/**
 * @param trades the trades at one decision time and threshold
 * @param threshold the threshold they were made at
 */
export function summarize(trades: readonly Trade[], threshold: number): Summary {
  const n = trades.length;
  const stake = sum(trades.map((t) => t.stake));
  return {
    threshold,
    trades: n,
    perDollar: measure(trades.map((t) => t.perDollar)),
    closingLineValue: measure(present(trades.map((t) => t.closingLineValue))),
    venueClose: measure(present(trades.map((t) => t.venueClose))),
    pooledPerDollar: n === 0 ? null : r4(sum(trades.map((t) => t.profit)) / stake),
    paidShare: n === 0 ? null : r4(trades.filter((t) => t.profit > 0).length / n),
    meanNetEdge: n === 0 ? null : r4(sum(trades.map((t) => t.netEdge)) / n),
    capacityContracts: sum(trades.map((t) => t.capacity)),
    stakedUsd: r4(stake * SIZE_CONTRACTS),
    perDollarBookCurrent: measure(trades.filter((t) => !t.topMoved).map((t) => t.perDollar)),
    topMovedTrades: trades.filter((t) => t.topMoved).length,
  };
}

export type Reading = "first" | "final";
export type Status =
  | "interim, no verdict"
  | "edge"
  | "loss: the rule is rejected"
  | "not shown yet"
  | "no reproducible edge shown";

export interface Verdict {
  status: Status;
  /** The fewest trades at the primary threshold across the decision times. */
  fewestTrades: number;
  note: string;
}

/**
 * The plan's one line. A verdict is given only at a reading the operator
 * asks for by name, and only when the sample has reached it; every other
 * run is interim, whatever its intervals say.
 * @param primary the primary threshold's summary at each decision time
 * @param reading the reading asked for, or null
 */
export function verdict(primary: readonly Summary[], reading: Reading | null): Verdict {
  const fewest = Math.min(...primary.map((s) => s.trades));
  const need = reading === "final" ? FINAL_READING_TRADES : FIRST_READING_TRADES;
  if (fewest < FIRST_READING_TRADES)
    return {
      status: "interim, no verdict",
      fewestTrades: fewest,
      note: `fewer than ${String(FIRST_READING_TRADES)} trades at a decision time: nothing is concluded, in either direction`,
    };
  if (reading === null || fewest < need)
    return {
      status: "interim, no verdict",
      fewestTrades: fewest,
      note:
        reading === null
          ? `the sample has reached the ${fewest >= FINAL_READING_TRADES ? "final" : "first"} reading: it is read once, by a run asked for with reading=`
          : `the final reading needs ${String(FINAL_READING_TRADES)} trades at both decision times`,
    };
  const cis = primary.map((s) => s.perDollar.ci95);
  if (cis.some((c) => c !== null && c.hi < 0))
    return {
      status: "loss: the rule is rejected",
      fewestTrades: fewest,
      note: "the primary interval lies wholly below zero at a decision time",
    };
  if (cis.every((c) => c !== null && c.lo > 0))
    return {
      status: "edge",
      fewestTrades: fewest,
      note: "the primary interval lies wholly above zero at both decision times; this approves nothing (D-163): the owner signs any next step",
    };
  return reading === "final"
    ? {
        status: "no reproducible edge shown",
        fewestTrades: fewest,
        note: "final reading: the test ends",
      }
    : {
        status: "not shown yet",
        fewestTrades: fewest,
        note: `first reading: the test continues to ${String(FINAL_READING_TRADES)} trades at both decision times`,
      };
}
