/**
 * Track B4 — sample-size targets when observations are clustered.
 *
 * `power.ts` gives the n a test needs if every game were independent. With
 * a design effect d (cluster-bootstrap.ts), the same test needs about d·n
 * observations, and, because clusters are what is really sampled, about
 * d·n / m clusters of average size m. A design effect below 1 (negative
 * within-cluster correlation) is not trusted to shrink a target: the
 * independent n is kept. Normal approximation, as in power.ts. Pure.
 *
 * This only computes targets. The registered targets (D-163 C-4, as
 * amended by D-184: 1,470, 849, 300) are the owner's and are not changed
 * by it.
 */
import { requiredN, type PowerInput } from "./power.ts";

export interface ClusteredTarget {
  /** Independent-games target from power.ts. */
  independentN: number;
  deff: number;
  /** Observations needed under clustering. */
  n: number;
  /** Clusters needed at the given average size. */
  clusters: number;
}

export function requiredNClustered(
  i: PowerInput & { delta: number; deff: number; meanClusterSize: number },
): ClusteredTarget {
  if (!(i.meanClusterSize >= 1)) throw new Error("meanClusterSize must be at least 1");
  const independentN = requiredN(i);
  const deff = Math.max(1, i.deff);
  const n = Math.ceil(independentN * deff - 1e-9);
  return { independentN, deff, n, clusters: Math.ceil(n / i.meanClusterSize - 1e-9) };
}
