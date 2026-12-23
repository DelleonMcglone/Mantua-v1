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
 * A candidate with no approved return has nothing to perturb: no shift
 * can give it a stake. Pure and seeded.
 */

import { seededRandom } from "../calibration/random.ts";
import { normalFrom } from "../scenarios/gaussian.ts";
import { optimizeAllocation, type Candidate, type OptimizerInput } from "./optimizer.ts";
import { r2, r4 } from "./types.ts";

export const DEFAULT_SHIFTS = [-0.05, -0.02, -0.01, 0.01, 0.02, 0.05] as const;
export const SENSITIVITY_SEED = 20261223;
const clamp = (x: number): number => Math.min(Math.max(x, 0.0001), 0.9999);

const moved = (c: Candidate, by: number): Candidate =>
  c.expectedReturn
    ? {
        ...c,
        expectedReturn: {
          ...c.expectedReturn,
          pCentral: clamp(c.expectedReturn.pCentral + by),
          p25: clamp(c.expectedReturn.p25 + by),
          p10: clamp(c.expectedReturn.p10 + by),
        },
      }
    : c;

/**
 * @param i the optimizer's input
 * @param o the shifts, and the size, number and seed of the random errors
 */
export function probabilitySensitivity(
  i: OptimizerInput,
  o: { shifts?: readonly number[]; noiseSd?: number; draws?: number; seed?: number } = {},
) {
  const base = optimizeAllocation(i);
  const contractsOf = (a: typeof base, id: string) =>
    a.allocations.find((x) => x.candidateId === id)?.contracts ?? 0;
  const ids = i.candidates.map((c) => c.id).sort();
  const shifts = (o.shifts ?? DEFAULT_SHIFTS).map((shift) => {
    const a = optimizeAllocation({ ...i, candidates: i.candidates.map((c) => moved(c, shift)) });
    return {
      shift,
      status: a.status,
      stakeUsd: a.totals.stakeUsd,
      stakeChangeUsd: r2(a.totals.stakeUsd - base.totals.stakeUsd),
      candidates: ids.map((id) => ({
        candidateId: id,
        contracts: contractsOf(a, id),
        change: contractsOf(a, id) - contractsOf(base, id),
      })),
    };
  });
  const sd = o.noiseSd ?? 0.02;
  const draws = o.draws ?? 50;
  const normal = normalFrom(seededRandom(o.seed ?? SENSITIVITY_SEED));
  const runs = Array.from({ length: draws }, () =>
    optimizeAllocation({
      ...i,
      candidates: [...i.candidates]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((c) => moved(c, normal() * sd)),
    }),
  );
  const stakes = runs.map((a) => a.totals.stakeUsd);
  const mean = (xs: readonly number[]) =>
    xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0;
  const downOnePoint = shifts.find((x) => x.shift === -0.01);
  return {
    kind: "advisory" as const,
    executable: false as const,
    base: { status: base.status, stakeUsd: base.totals.stakeUsd },
    shifts,
    noise: {
      sd,
      draws,
      seed: o.seed ?? SENSITIVITY_SEED,
      meanStakeUsd: r2(mean(stakes)),
      minStakeUsd: r2(Math.min(...stakes, Infinity) === Infinity ? 0 : Math.min(...stakes)),
      maxStakeUsd: r2(Math.max(...stakes, 0)),
      shareWithNoStake: draws > 0 ? r4(stakes.filter((x) => x === 0).length / draws) : 0,
      candidates: ids.map((id) => ({
        candidateId: id,
        baseContracts: contractsOf(base, id),
        meanContracts: r2(mean(runs.map((a) => contractsOf(a, id)))),
        shareDropped:
          draws > 0 ? r4(runs.filter((a) => contractsOf(a, id) === 0).length / draws) : 0,
      })),
    },
    /** The share of the base stake that goes when every probability is one point lower; null without that shift or a base stake. */
    stakeLostPerPointDown:
      downOnePoint && base.totals.stakeUsd > 0
        ? r4(-downOnePoint.stakeChangeUsd / base.totals.stakeUsd)
        : null,
  };
}
export type Sensitivity = ReturnType<typeof probabilitySensitivity>;
