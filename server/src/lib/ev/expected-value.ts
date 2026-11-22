/**
 * Task 014 — `expected_value(contract_id, side, size, as_of, costs)`: read
 * every input at as_of (`ev-inputs-read.ts`), then `evaluate`. NO buys the
 * other outcome token of the same market (Polymarket's binary markets are
 * complementary tokens), at its own book and under its own spec.
 */

import type { DB } from "../../db/client.ts";
import type { CostModel } from "./costs.ts";
import { liquidityOf } from "../liquidity/ev-liquidity.ts";
import { evaluate } from "./evaluate.ts";
import { readEvInputs, type SignalLoader } from "./ev-inputs-read.ts";

export type { SignalLoader } from "./ev-inputs-read.ts";

/**
 * @param db the Drizzle client
 * @param contractId the YES contract
 * @param side yes or no
 * @param size contracts
 * @param asOf unix ms
 * @param costs the next task's cost model, or null (before costs)
 * @param loadSignal an approved signal's loader (evaluation scripts only), or none
 * @returns the evaluation, or null when the contract or its game is unknown
 */
export async function expectedValue(
  db: DB,
  contractId: string,
  side: "yes" | "no",
  size: number,
  asOf: number,
  costs: CostModel | null = null,
  loadSignal?: SignalLoader,
) {
  const i = await readEvInputs(db, contractId, side, size, asOf, costs, loadSignal);
  if (!i) return null;
  const r = evaluate(i);
  // Task 017: every EV result carries its liquidity label and conservative capacity
  return { ...r, capacity: liquidityOf(i, r) };
}

/** An EV result as `expectedValue` returns it: the evaluation plus Task 017's capacity. */
export type EvWithCapacity = NonNullable<Awaited<ReturnType<typeof expectedValue>>>;
