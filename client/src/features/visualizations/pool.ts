/**
 * Task 118 — whether a Mantua pool price is one a trade can fill at now:
 * the pool is open and its price was captured recently. A price captured
 * more than fifteen minutes ago is stale (the brief's own rule): the pool
 * may have moved, so it is shown but not called executable. Pure.
 */
import { bps, num, rec } from "./guards.ts";

/** A pool price older than this is stale. */
export const POOL_STALE_SECONDS = 15 * 60;

export interface PoolPrice {
  /** For the side the result is about, basis points. */
  bps: number;
  open: boolean;
  /** Seconds since the price was captured; null when the result does not say. */
  ageSeconds: number | null;
  /** Open, and captured within the last fifteen minutes. */
  executable: boolean;
}

/**
 * @param market the `market` block of a `mantua_analyze_market` result
 * @returns the pool's price and whether it is executable, or null without a price
 */
export function poolPrice(market: unknown): PoolPrice | null {
  const m = rec(market);
  const price = bps(m?.["impliedProbabilityBps"]);
  if (!m || price === null) return null;
  const open = m["state"] === "OPEN";
  const age = num(m["priceAgeSeconds"]);
  const ageSeconds = age !== null && age >= 0 ? age : null;
  return {
    bps: price,
    open,
    ageSeconds,
    executable: open && ageSeconds !== null && ageSeconds <= POOL_STALE_SECONDS,
  };
}

/** "Mantua market price", qualified when the pool is closed or the price is old. */
export function poolLabel(p: PoolPrice): string {
  if (!p.open) return "Mantua market price (pool not open)";
  if (p.executable) return "Mantua market price";
  if (p.ageSeconds === null) return "Mantua market price (age not stated)";
  const minutes = Math.round(p.ageSeconds / 60);
  const ago = minutes < 60 ? `${String(minutes)} min` : `${String(Math.round(minutes / 60))} h`;
  return `Mantua market price (captured ${ago} ago)`;
}
