/**
 * Price-gap test — the numbers fixed by the pre-registration
 * (`docs/benchmarks/price-gap-2026-11-29/pre-registration.md`). Nothing
 * here may change after the first result is read: a change is a new
 * pre-registration with a new plan id. The script prints the plan file's
 * SHA-256 with every result.
 */

export const PLAN_ID = "price-gap-2026-11-29";
export const PLAN_PATH = "docs/benchmarks/price-gap-2026-11-29/pre-registration.md";

const HOUR = 3_600_000;

/** The two decision times, each its own test. An instant, not a window. */
export const DECISIONS = [
  { label: "kickoff − 24 h", offsetMs: 24 * HOUR },
  { label: "kickoff − 1 h", offsetMs: HOUR },
] as const;
export type DecisionLabel = (typeof DECISIONS)[number]["label"];

/** Contracts per trade (Task 014's backtest size). */
export const SIZE_CONTRACTS = 10;
/** Net edge per contract, after every cost, at which a side is traded. */
export const PRIMARY_THRESHOLD = 0.01;
/** Reported beside the primary threshold; never a verdict. */
export const SECONDARY_THRESHOLDS = [0, 0.02] as const;
/** A consensus row older than this at the decision time leaves the game out. */
export const MAX_CONSENSUS_AGE_MS = 90 * 60_000;

/** Below this many trades at either decision time: "interim, no verdict". */
export const FIRST_READING_TRADES = 100;
/** The final reading. There are no others. */
export const FINAL_READING_TRADES = 300;

export const SEED = 20261129;
export const RESAMPLES = 2000;
