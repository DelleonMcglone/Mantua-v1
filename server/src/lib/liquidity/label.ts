/**
 * Task 017 — one liquidity label per contract: deep, adequate, thin or
 * not tradeable, from documented thresholds.
 *
 * Not tradeable (no EV, no capacity): stale data; an empty, one-sided or
 * crossed book; ask depth below the venue's minimum order.
 *
 * Otherwise, on the side being bought (the asks):
 *   deep      spread ≤ 0.02, ≥ 1,000 contracts within 2¢ of the mid,
 *             concentration ≤ 0.6, fragile share ≤ 0.25, and five minutes
 *             after a buy the best ask holds ≥ half the size it had
 *             before, at whatever price it then is (when measured);
 *   adequate  spread ≤ 0.04 and ≥ 100 contracts within 2¢;
 *   thin      anything else.
 * Depth whose reliability is not measured can be at most adequate:
 * displayed depth is never taken as fully reliable on faith.
 * Pure.
 */

import type { BookProfile } from "./profile.ts";

export type LiquidityLabel = "deep" | "adequate" | "thin" | "not tradeable";
export const THRESHOLDS = {
  deep: { spread: 0.02, depth2c: 1000, concentration: 0.6, fragileShare: 0.25, refillShare: 0.5 },
  adequate: { spread: 0.04, depth2c: 100 },
} as const;

export interface Reliability {
  /** Share of newly displayed depth that is withdrawn soon after without trading; null: not measured. */
  fragileShare: number | null;
  /** The best ask's size five minutes after a buy over its size before, at whatever price; null: not measured. */
  refillShare: number | null;
}

/**
 * @param p the book profile at as_of
 * @param stale Task 012's staleness flag and reasons
 * @param minOrder the venue's minimum order, contracts
 * @param rel the reliability measures for the venue and liquidity level
 */
export function liquidityLabel(
  p: BookProfile,
  stale: { stale: boolean; reasons: readonly string[] },
  minOrder: number,
  rel: Reliability,
): { label: LiquidityLabel; reasons: string[] } {
  const no = (reason: string) => ({ label: "not tradeable" as const, reasons: [reason] });
  if (stale.stale) return no(`stale data: ${stale.reasons.join(", ")}`);
  if (p.bestBid === null && p.bestAsk === null) return no("empty book");
  if (p.bestBid === null || p.bestAsk === null) return no("one-sided book");
  if (p.crossed) return no("crossed book");
  if (p.ask.totalContracts < minOrder)
    return no(
      `ask depth ${String(p.ask.totalContracts)} below the minimum order of ${String(minOrder)}`,
    );
  const depth = p.ask.bands.find((b) => b.band === 0.02)?.contracts ?? 0;
  const spread = p.spread ?? Infinity;
  const d = THRESHOLDS.deep;
  const reasons: string[] = [];
  const measured = rel.fragileShare !== null && rel.refillShare !== null;
  if (!measured) reasons.push("depth reliability not measured: at most adequate");
  if ((rel.fragileShare ?? 0) > d.fragileShare) reasons.push("fragile depth");
  if (rel.refillShare !== null && rel.refillShare < d.refillShare)
    reasons.push("slow refill after trades");
  if ((p.ask.concentration ?? 1) > d.concentration) reasons.push("depth concentrated in one level");
  if (spread <= d.spread && depth >= d.depth2c && reasons.length === 0)
    return { label: "deep", reasons };
  const a = THRESHOLDS.adequate;
  if (spread <= a.spread && depth >= a.depth2c) return { label: "adequate", reasons };
  return {
    label: "thin",
    reasons: [...reasons, `spread ${String(spread)}, ${String(depth)} contracts within 2¢`],
  };
}
