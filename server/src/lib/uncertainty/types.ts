/**
 * Task 015 — the shared uncertainty model's types. Five sources, each
 * measured separately, each switchable off, each recorded with a note
 * saying what it measured or why it is not included. A source draws, for
 * simulation draw i, one or more of: a shift of P(home) in log-odds, a tie
 * rate, and a shift of the executable price.
 */

export const SOURCE_NAMES = ["estimation", "model", "input", "price", "contract"] as const;
export type SourceName = (typeof SOURCE_NAMES)[number];

/** A random stream: the next uniform value in [0, 1). */
export type Rand = () => number;

export interface Source {
  name: SourceName;
  /** False: recorded with its note, contributes nothing. */
  included: boolean;
  /** What was measured, or why the source is not included. */
  note: string;
  /** Shift of P(home), log-odds, for draw i. */
  logit?: (i: number, rand: Rand) => number;
  /** Tie rate for draw i. */
  tie?: (i: number, rand: Rand) => number;
  /** Regulation-tie rate (games tied after regulation) for draw i. */
  regTie?: (i: number, rand: Rand) => number;
  /** Shift of the executable price (probability units) for draw i. */
  price?: (i: number, rand: Rand) => number;
}

/** One draw's inputs to the quantity being simulated. */
export interface Draw {
  pHome: number;
  tie: number;
  regTie: number;
  priceShift: number;
}

export type Levels = Record<"50" | "80" | "95", [number, number]>;

/** The object that travels with a probability or an EV. */
export interface Uncertainty {
  central: number;
  intervals: Levels;
  sources: { name: SourceName; included: boolean; note: string }[];
  drawCount: number;
  seed: number;
  /** Each included source's approximate share of the 80% interval width. */
  attribution: { name: SourceName; share: number }[];
  /** The main driver in plain words, or null when the interval has no width. */
  driver: string | null;
  /** What would narrow the interval if a resolvable uncertainty resolved. */
  narrowing: { source: SourceName; ifResolved: string; width80: number }[];
}
