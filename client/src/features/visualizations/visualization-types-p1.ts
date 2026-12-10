/**
 * Task 118 — the P1 visualization kinds: a live game's scoreboard, the
 * expected-value calculator and a portfolio's exposure. Built by adapters
 * from validated tool results, like the P0 kinds in visualization-types.ts.
 */
import type { Base } from "./visualization-types.ts";

/** One period's points; null when the play log does not give them. */
export interface PeriodScore {
  period: number;
  home: number | null;
  away: number | null;
  /** The period being played now. */
  inProgress: boolean;
}

/** One box-score line as the feed displays it ("7:01", "3-9", "312"). */
export interface BoxLine {
  key: string;
  label: string;
  home: string | null;
  away: string | null;
}

export interface LiveGame extends Base {
  kind: "live_game";
  home: string;
  away: string;
  homeScore: number | null;
  awayScore: number | null;
  /** In play, or over. A game not started has no scoreboard. */
  state: "in play" | "final";
  period: number | null;
  clock: string | null;
  /** The team with the ball, when the latest play says. */
  possession: string | null;
  periods: PeriodScore[];
  box: BoxLine[];
  /** When the box score was taken; the frame's own time is the score's. */
  boxAsOf: string | null;
}

/** A starting value of the calculator, and where it came from. */
export interface EvSeed {
  /** Basis points; null leaves the field empty for the reader. */
  bps: number | null;
  /** What the number is, or why the field is empty. */
  label: string;
}

export interface EvSimulator extends Base {
  kind: "ev_simulator";
  /** The team the contract pays on. */
  outcome: string;
  price: EvSeed;
  probability: EvSeed;
  /** True only when the price is an open Mantua pool's, captured recently. */
  priceExecutable: boolean;
}

export interface ExposureRow {
  id: string;
  label: string;
  /** The game the position is on; null when the result did not say. */
  eventId: string | null;
  /** Current value in USD; null when the position has no price. */
  valueUsd: number | null;
  pnlUsd: number | null;
}

export interface PortfolioExposure extends Base {
  kind: "portfolio_exposure";
  /** Paper positions: virtual money, never mixed with the wallet's. */
  simulated: boolean;
  rows: ExposureRow[];
  /** Sum of the priced rows. */
  totalUsd: number;
  /** The largest position's share of `totalUsd`, 0 to 1; null with nothing priced. */
  largestPosition: { label: string; share: number } | null;
  /** The largest single game's share, when positions sit on more than one game. */
  largestEvent: { share: number; positions: number } | null;
  unpriced: number;
}

/** How the tool says the two Brier scores stand against chance. */
export const BRIER_LABELS = [
  "too few to judge",
  "within the noise",
  "agent better",
  "agent worse",
] as const;
export type BrierLabel = (typeof BRIER_LABELS)[number];

/** One 10-point band of predicted probability. */
export interface CalibrationBin {
  fromBps: number;
  toBps: number;
  count: number;
  /** Null for an empty band. */
  meanPredictedBps: number | null;
  hitRateBps: number | null;
  /** The band has at least the minimum number of games to be read. */
  enough: boolean;
}

export interface Calibration extends Base {
  kind: "calibration";
  /** The version the record is for; null for every version together. */
  modelVersion: string | null;
  period: { from: string; to: string } | null;
  /** Settled games, one forecast each. */
  games: number;
  minPerBand: number;
  /** Fewest matched games before the two Brier scores are compared in words. */
  minToCompare: number;
  bins: CalibrationBin[];
  /** Both on the same `n` games; null when none has a reference price. */
  scores: {
    n: number;
    mantuaBrier: number;
    referenceBrier: number;
    /** The tool's own reading of the difference against chance; null when it gave none. */
    label: BrierLabel | null;
  } | null;
  versions: { version: string; games: number }[];
}
