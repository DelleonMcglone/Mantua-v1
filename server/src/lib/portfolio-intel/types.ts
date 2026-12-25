/**
 * Portfolio intelligence (PORT-01..05) — the shared shapes.
 *
 * An event is one real-world contest, whatever venue lists it and whatever
 * league it belongs to. Its outcomes are mutually exclusive and exhaustive:
 * exactly one of them happens. A position is a claim on one event that
 * pays a fixed amount per contract in each outcome, so two sides of one
 * game, the three results of a soccer match, and the same game held on two
 * venues are all described exactly, by what they pay in each outcome, and
 * never by a pairwise correlation number.
 *
 * Everything here is data for analysis. Nothing places, prepares or signs
 * an order.
 */

import type { AccountType } from "../ledger/types.ts";

export type { AccountType };

export interface IntelEvent {
  /** The canonical event id: the same for every venue that lists the event. */
  eventId: string;
  league: string;
  home: string;
  away: string;
  /** The slate label the correlation model groups by (an NFL week, a matchday). */
  week: string;
  /**
   * The mutually exclusive, exhaustive outcomes, ordered from the home
   * side's best result to the away side's best result
   * (for example home, draw, away).
   */
  outcomes: readonly string[];
  /**
   * The probability of each outcome, in the same order, summing to one:
   * the market consensus (the production baseline under D-163). Null when
   * none is known: the event is then never simulated, and every position on
   * it is carried at its largest loss.
   */
  probabilities: readonly number[] | null;
  /** Why there are no probabilities (none stored, too old, the game has started), when the reader says. */
  unavailable?: string | null;
  /**
   * The canonical kickoff, unix ms. The optimizer derives the decision time
   * of an approved signal from this and as_of, never from a caller's label:
   * an event without one has no decision time, so no signal is used on it.
   */
  kickoffMs?: number | null;
}

export interface IntelPosition {
  id: string;
  accountType: AccountType;
  accountId: string;
  venue: string;
  contractId: string;
  eventId: string;
  /** The outcome the contract names. */
  outcome: string;
  /** `yes` pays 1 per contract when the outcome happens; `no` pays 1 when it does not. */
  side: "yes" | "no";
  /** The team the position pays on, when it pays on one (a draw has none). */
  teamKey: string | null;
  contracts: number;
  /** Dollars paid, fees included: the most the position can lose. */
  costUsd: number;
  /**
   * What the position counts for in the capital figure it is analysed with
   * (the ledger's exit value, or its cost where the ledger has none).
   * Absent: its cost.
   */
  valueUsd?: number;
  /** Held by an account a reset archived: its cash and value are in no capital figure. */
  archived?: boolean;
  /** Per-contract payout by outcome where the contract's rules differ from 1 / 0 (a half-paying tie). */
  payoutBy?: Readonly<Record<string, number>>;
  openedAt: number;
}

export const ADVISORY_NOTE =
  "Advisory analysis only. Nothing here places, prepares or approves a trade: any trade still goes through the trade preview and the risk checks of the execution layer.";

/** Plain code-unit order: the same on every machine, whatever its locale. */
export const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Half a cent goes away from zero, so a loss and the cost it is made of round alike. */
export const r2 = (x: number): number => (Math.sign(x) * Math.round(Math.abs(x) * 100)) / 100 + 0;
/** To the ledger's own unit, a millionth of a dollar: figures stay exact until they are shown. */
export const r6 = (x: number): number => (Math.sign(x) * Math.round(Math.abs(x) * 1e6)) / 1e6 + 0;
export const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
