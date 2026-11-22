/**
 * Task 016 — the venue's trading fee for an order, from the schedule in
 * force. Polymarket's documented formula, per fill:
 *
 *   fee = shares × rate × p × (1 − p)      (USDC, taker only)
 *
 * rounded to the schedule's decimals (5), with anything under the smallest
 * fee (0.00001) charged as zero. A maker pays the maker rate (0). Rates
 * and rounding always come from the schedule version, never from code.
 * Pure.
 */

import type { Fill } from "../venue-data/executable.ts";
import type { FeeParams } from "./schedule.ts";

export type OrderType = "taker" | "maker";

/**
 * @param x a fee in USD
 * @param p the schedule's rounding rules
 */
export function roundFee(x: number, p: Pick<FeeParams, "roundDecimals" | "minFeeUsd">): number {
  const k = 10 ** p.roundDecimals;
  const r = Math.round(x * k + 1e-9) / k;
  return r < p.minFeeUsd ? 0 : r;
}

/**
 * The fee on one fill.
 * @param p the fee parameters in force
 * @param contracts contracts filled
 * @param price the fill price in (0, 1)
 * @param orderType taker or maker
 */
export function fillFee(
  p: FeeParams,
  contracts: number,
  price: number,
  orderType: OrderType,
): number {
  const rate = orderType === "maker" ? (p.takerOnly ? 0 : p.makerRate) : p.takerRate;
  return roundFee(contracts * rate * price * (1 - price), p);
}

/**
 * The fee on an order's fills (each fill is its own match, so each is
 * rounded on its own).
 * @param p the fee parameters in force
 * @param fills the per-level fills of the order (Task 012's book walk)
 * @param orderType taker or maker
 * @returns the fee in USD, to the schedule's decimals
 */
export function orderFee(p: FeeParams, fills: readonly Fill[], orderType: OrderType): number {
  const k = 10 ** p.roundDecimals;
  return (
    Math.round(fills.reduce((a, f) => a + fillFee(p, f.contracts, f.price, orderType), 0) * k) / k
  );
}
