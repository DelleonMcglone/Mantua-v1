/**
 * PORT-05 — how the optimizer's allocation moves when the probabilities
 * it was given are wrong.
 *
 *   shifts   every approved probability (central, 25th and 10th
 *            percentile) moved by the same amount, for each amount: the
 *            allocation is recomputed and compared with the base one
 *   noise    each candidate's probabilities moved by its own seeded
 *            normal error, many times: the spread of the total stake and
 *            how often each candidate drops out
 *
 * It runs under the committed policy, settings and eligibility list, read
 * here as `optimizer.ts` reads them, and perturbs only the returns that
 * `eligibleProbability` approved. A candidate with no approved return has
 * nothing to perturb: no shift can give it a stake. The number of shifts
 * and draws is bounded. Seeded; no order is placed or prepared.
 */

import { committedContext } from "./context.ts";
import {
  refusedSensitivity,
  sensitivityFrom,
  type AllocationRequest,
  type Sensitivity,
  type SensitivityOptions,
} from "./optimizer-internal.ts";

export { DEFAULT_SHIFTS, MAX_DRAWS, MAX_SHIFTS, SENSITIVITY_SEED } from "./optimizer-internal.ts";
export type { Sensitivity, SensitivityOptions } from "./optimizer-internal.ts";

/**
 * @param req the optimizer's request
 * @param o the shifts, and the size, number and seed of the random errors
 * @returns the sensitivity, or a refusal with the reason when the committed context cannot be read (the responses are missing or malformed)
 * @throws when an option is out of its bounds
 */
export async function probabilitySensitivity(
  req: AllocationRequest,
  o: SensitivityOptions = {},
): Promise<Sensitivity> {
  let ctx;
  try {
    ctx = committedContext(req.asOf, req.responses);
  } catch (e) {
    return refusedSensitivity([
      `the committed policy, settings and responses could not be read, so nothing is analysed: ${e instanceof Error ? e.message : String(e)}`,
    ]);
  }
  return sensitivityFrom(req, ctx, o);
}
