/**
 * Task 010 — the automatic demotion rule for the production model
 * (docs/shadow-promotion-criteria.md): over its last 200 scored games at a
 * decision time, log loss minus the decision-time consensus with mean
 * above +0.10 and lower bound above +0.05, or a calibration slope interval
 * entirely outside [0.5, 2.0]. Beyond anything seen in Task 007, so it
 * catches a broken model, not a weaker one. The caller falls back to
 * market consensus and alerts; it never promotes a replacement. Pure.
 */

import type { MeanCi } from "./criteria.ts";

export const DEMOTION_GAMES = 200;
export const SEVERE_MEAN = 0.1;
export const SEVERE_LOWER = 0.05;
export const SLOPE_BAND: [number, number] = [0.5, 2.0];

export interface RecentProduction {
  n: number;
  vsMarket: MeanCi | null;
  slopeCi: [number, number] | null;
}

export function severeDemotion(r: RecentProduction): { demote: boolean; reasons: string[] } {
  if (r.n < DEMOTION_GAMES) return { demote: false, reasons: [] };
  const reasons: string[] = [];
  if (r.vsMarket && r.vsMarket.mean > SEVERE_MEAN && r.vsMarket.lo > SEVERE_LOWER)
    reasons.push(
      `log loss ${r.vsMarket.mean.toFixed(3)} above the market (lower bound ${r.vsMarket.lo.toFixed(3)}) over ${String(r.n)} games`,
    );
  if (r.slopeCi && (r.slopeCi[1] < SLOPE_BAND[0] || r.slopeCi[0] > SLOPE_BAND[1]))
    reasons.push(
      `calibration slope interval [${r.slopeCi[0].toFixed(2)}, ${r.slopeCi[1].toFixed(2)}] outside [${String(SLOPE_BAND[0])}, ${String(SLOPE_BAND[1])}]`,
    );
  return { demote: reasons.length > 0, reasons };
}
