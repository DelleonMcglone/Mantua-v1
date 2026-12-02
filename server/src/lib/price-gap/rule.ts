/**
 * Price-gap test — the rule (pre-registration, sections 3 to 5). Pure.
 *
 * Every figure of a side comes from one `expected_value` result at the
 * decision time (Tasks 012 to 017): the payout probability, the average
 * fill, the costs, net EV per contract, usable depth and capacity. This
 * file reads those figures off the result and compares them with the
 * plan's thresholds. It prices nothing and estimates no cost.
 */

import type { EvWithCapacity } from "../ev/expected-value.ts";
import { MAX_CONSENSUS_AGE_MS, SIZE_CONTRACTS } from "./plan.ts";

export type Team = "home" | "away";

/** What the rule needs from one `expected_value` result. */
export interface SideFigures {
  /** Task 013's payout probability of the consensus under the contract's rules. */
  payoutProbability: number;
  /** Task 012's book walk of the fixed size: the average price paid. */
  averageFill: number;
  bestAsk: number;
  filledContracts: number;
  complete: boolean;
  /** Fees + other per contract: what a fill is charged (the delay is a forecast, not a charge). */
  charged: number;
  /** Task 016's net EV per contract: payout probability − fill − (fees + delay + other). */
  netEdge: number;
  /** Task 017's usable depth on the asks, contracts. */
  usableDepth: number;
  /** Task 017's central EV capacity, contracts. */
  capacity: number;
  consensusAsOf: number;
  bookReceivedAt: number;
}

export type SideEval = { evaluable: false; reason: string } | ({ evaluable: true } & SideFigures);

/**
 * Read the rule's figures off an `expected_value` result.
 * @param ev the result at the fixed size with Task 016's cost model, or null when the contract or game is unknown
 * @param charged the fees + other per contract of the result's costs (Task 014's backtest definition)
 */
export function sideOf(ev: EvWithCapacity | null, charged: number): SideEval {
  if (ev === null) return { evaluable: false, reason: "unknown contract or game" };
  if (!ev.evaluable) return { evaluable: false, reason: ev.reason };
  if (ev.netEv === null || ev.costs === null)
    return { evaluable: false, reason: "no cost estimate" };
  if (ev.capacity === null) return { evaluable: false, reason: "no capacity" };
  return {
    evaluable: true,
    payoutProbability: ev.payout.probability,
    averageFill: ev.price.averagePrice,
    bestAsk: ev.price.topOfBook,
    filledContracts: ev.price.filled,
    complete: ev.price.complete,
    charged,
    netEdge: ev.netEv.perContract,
    usableDepth: ev.capacity.usableDepth,
    capacity: ev.capacity.capacity.central,
    consensusAsOf: ev.sources.probabilityAsOf,
    bookReceivedAt: ev.sources.bookReceivedAt,
  };
}

/** One side of a game at a decision time, with what happened afterwards. */
export interface Side {
  contractId: string;
  team: Team;
  /** The stored book at the decision time: none, stale by Task 012's rule, or fresh. */
  book: "none" | "stale" | "fresh";
  eval: SideEval;
  /** The venue's recorded settlement payout per contract. */
  settlementPayout: number;
  /** The closing consensus's payout probability under the contract's rules, or null. */
  closingPayoutProbability: number | null;
  /** The mid of the last fresh stored book at kickoff, or null. */
  venueCloseMid: number | null;
  /** True when a top-of-book change received after the stored book shows a different best ask. */
  topMoved: boolean;
}

export interface GameAtDecision {
  gameId: string;
  kickoffMs: number;
  decision: string;
  asOf: number;
  /** The consensus row's time at the decision time, or null when there is none. */
  consensusAsOf: number | null;
  /** The game's sides whose settlement is recorded. */
  sides: Side[];
}

/**
 * @param g the game at a decision time
 * @returns true when the consensus is at most 90 minutes older than the decision time
 */
export function consensusFresh(g: Pick<GameAtDecision, "asOf" | "consensusAsOf">): boolean {
  return g.consensusAsOf !== null && g.asOf - g.consensusAsOf <= MAX_CONSENSUS_AGE_MS;
}

type Evaluated = Side & { eval: { evaluable: true } & SideFigures };

/**
 * The sides the rule may consider: evaluable, with a consensus no older
 * than the limit (the row the evaluation itself used).
 * @param g the game at a decision time
 */
export function eligibleSides(g: GameAtDecision): Evaluated[] {
  return g.sides.filter(
    (s): s is Evaluated =>
      s.eval.evaluable && g.asOf - s.eval.consensusAsOf <= MAX_CONSENSUS_AGE_MS,
  );
}

/**
 * The fill condition: all contracts fill and Task 017's usable depth covers the size.
 * @param f the side's figures
 */
export function fills(f: SideFigures): boolean {
  return f.complete && f.filledContracts >= SIZE_CONTRACTS && f.usableDepth >= SIZE_CONTRACTS;
}

/**
 * The rule: trade the side whose net edge per contract is at least the
 * threshold. At most one trade per game: the larger net edge, the home
 * side when equal.
 * @param g the game at a decision time
 * @param threshold net edge per contract, after every cost
 * @returns the side traded, or null
 */
export function pickTrade(g: GameAtDecision, threshold: number): Evaluated | null {
  const passing = eligibleSides(g).filter(
    (s) => fills(s.eval) && s.eval.netEdge >= threshold - 1e-12,
  );
  const home = (s: Side): number => (s.team === "home" ? 1 : 0);
  passing.sort((a, b) => b.eval.netEdge - a.eval.netEdge || home(b) - home(a));
  return passing[0] ?? null;
}
