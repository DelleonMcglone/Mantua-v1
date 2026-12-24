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
 * It takes the optimizer's request and reads its inputs as `optimizer.ts`
 * does (`request.ts`), and perturbs only the returns that
 * `eligibleProbability` approved. A candidate with no approved return has
 * nothing to perturb: no shift can give it a stake. The number of shifts
 * and draws is bounded. Seeded; no order is placed or prepared.
 */

import type { DB } from "../../db/client.ts";
import {
  MAX_SHIFTS,
  refusedSensitivity,
  sensitivityFrom,
  sensitivityOptionsProblem,
  type Sensitivity,
  type SensitivityOptions,
} from "./optimizer-internal.ts";
import { accepted, listOnce, once, readRequest, type PortfolioRequest } from "./request.ts";

export { DEFAULT_SHIFTS, MAX_DRAWS, MAX_SHIFTS, SENSITIVITY_SEED } from "./optimizer-internal.ts";
export type { Sensitivity, SensitivityOptions } from "./optimizer-internal.ts";

/** The caller's options, read once as the request is (`request.ts`). */
const optionsOnce = (o: unknown) =>
  accepted((): SensitivityOptions => {
    const { shifts, ...rest } = once(
      o,
      ["draws", "noiseSd", "seed", "shifts"],
      "the sensitivity options",
    );
    return {
      ...rest,
      ...(shifts === undefined
        ? {}
        : { shifts: listOnce(shifts, MAX_SHIFTS, "the shifts", (x) => x as number) }),
    };
  });

/**
 * @param db the Drizzle client
 * @param req the optimizer's request
 * @param o the shifts, and the size, number and seed of the random errors
 * @returns the sensitivity, or a refusal with the reason when the request or an option is not accepted or the inputs cannot be read
 */
export async function probabilitySensitivity(
  db: DB,
  req: PortfolioRequest,
  o: SensitivityOptions = {},
): Promise<Sensitivity> {
  const nothing = (why: string) => refusedSensitivity([`nothing is analysed: ${why}`]);
  const options = optionsOnce(o);
  if (!options.ok) return nothing(options.reason);
  const why = sensitivityOptionsProblem(options.value);
  if (why !== null) return nothing(why);
  const r = await readRequest(db, req, Date.now());
  if (!r.ok) return nothing(r.reason);
  return sensitivityFrom(r.value.request, r.value.context, options.value);
}
