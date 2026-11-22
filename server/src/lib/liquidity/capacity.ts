/**
 * Task 017 — capacity: how much can be traded before the edge is gone.
 *
 *  - EV capacity: the largest size at which net EV per contract stays
 *    above zero, at the central estimate and at the interval's low bound
 *    (the conservative one). Net EV comes from Tasks 014, 015 and 016
 *    through `evAt`.
 *  - Impact capacity: the largest size whose price impact (Task 016's
 *    impact component, average fill − best price) stays within
 *    IMPACT_LIMIT, whatever the EV.
 *  - Usable depth: displayed depth less the fragile share measured for the
 *    venue and liquidity level; unmeasured depth is cut by
 *    UNMEASURED_HAIRCUT. Capacity never exceeds it.
 * This file prices nothing: every number arrives through the callbacks.
 * Pure.
 */

export const IMPACT_LIMIT = 0.02;
/** Depth whose reliability has not been measured is counted at half. */
export const UNMEASURED_HAIRCUT = 0.5;

export interface EvPoint {
  size: number;
  /** Net EV per contract: central, and the 95% interval's ends. */
  net: number;
  low: number;
  high: number;
}
/** Net EV at a size from Tasks 014–016, or null when it cannot be evaluated there. */
export type EvAt = (size: number) => EvPoint | null;
/** Task 016's impact per contract at a size, or null when the size does not fill. */
export type ImpactAt = (size: number) => number | null;

/**
 * @param displayed contracts displayed on the side being taken
 * @param fragileShare the measured fragile share, or null when not measured
 * @returns whole contracts counted as reliably there
 */
export function usableDepth(displayed: number, fragileShare: number | null): number {
  return Math.floor(displayed * (1 - (fragileShare ?? UNMEASURED_HAIRCUT)) + 1e-9);
}

/**
 * The largest whole size in [min, max] that passes, for a test that passes
 * up to some size and fails beyond it.
 * @returns the size, or 0 when even the minimum fails
 */
export function largestWhere(min: number, max: number, ok: (size: number) => boolean): number {
  if (max < min || !ok(min)) return 0;
  let lo = min;
  let hi = max;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ok(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * @param evAt net EV at a size
 * @param impactAt impact per contract at a size
 * @param minOrder the venue's minimum order
 * @param usable usable depth (see `usableDepth`)
 */
export function capacity(evAt: EvAt, impactAt: ImpactAt, minOrder: number, usable: number) {
  const positive = (pick: (p: EvPoint) => number) => (size: number) => {
    const p = evAt(size);
    return p !== null && pick(p) > 0;
  };
  const central = largestWhere(
    minOrder,
    usable,
    positive((p) => p.net),
  );
  const conservative = largestWhere(
    minOrder,
    usable,
    positive((p) => p.low),
  );
  const impact = largestWhere(minOrder, usable, (s) => {
    const i = impactAt(s);
    return i !== null && i <= IMPACT_LIMIT + 1e-9;
  });
  return {
    usableDepth: usable,
    ev: { central, conservative },
    impact: { limit: IMPACT_LIMIT, size: impact },
    netEvAtConservative: conservative > 0 ? evAt(conservative) : null,
  };
}

/**
 * Net EV with its interval against size, so the turn to negative is visible.
 * @param evAt net EV at a size
 * @param minOrder the smallest size
 * @param usable the largest size
 * @param points how many sizes (geometric spacing)
 */
export function capacityCurve(evAt: EvAt, minOrder: number, usable: number, points = 8): EvPoint[] {
  if (usable < minOrder) return [];
  const sizes = new Set<number>([minOrder, usable]);
  for (let k = 1; k < points - 1; k++)
    sizes.add(Math.round(minOrder * (usable / minOrder) ** (k / (points - 1))));
  return [...sizes].sort((a, b) => a - b).flatMap((s) => evAt(s) ?? []);
}
