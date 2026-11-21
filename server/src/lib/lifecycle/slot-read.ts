/**
 * Task 010 — reading what the NFL win-probability slot serves, at runtime.
 * The answer is cached for 60 seconds, so the kill switch takes effect
 * within a minute. If a read fails, the last known answer stands; with
 * none yet, the committed initial state (migration 0041: the deployed
 * estimator in production) — a database blip never flips what users see.
 */

import { MARKET_CONSENSUS, type ModelRef } from "./types.ts";

export const SLOT = "nfl-win-probability";
/** The deployed estimator (D-154 weights), the one model the serving path can run. */
export const PRODUCTION_ESTIMATOR = "v_fix_structural";
/** The initial production entry seeded by migration 0041 (Task 007 frozen version). */
export const INITIAL_SERVING: ModelRef = {
  model: PRODUCTION_ESTIMATOR,
  version: "task-003+82bd451eb7f9",
};
export const SLOT_TTL_MS = 60_000;

export type Serving = ModelRef | typeof MARKET_CONSENSUS;

/**
 * @param load reads the slot from the lifecycle log
 * @param now the clock (injected for tests)
 */
export function createSlotReader(
  load: () => Promise<Serving>,
  now: () => number = Date.now,
): () => Promise<Serving> {
  let cached: { value: Serving; at: number } | null = null;
  return async () => {
    if (cached && now() - cached.at < SLOT_TTL_MS) return cached.value;
    try {
      cached = { value: await load(), at: now() };
      return cached.value;
    } catch {
      return cached?.value ?? INITIAL_SERVING;
    }
  };
}
