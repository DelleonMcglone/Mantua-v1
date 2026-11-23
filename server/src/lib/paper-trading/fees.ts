/**
 * Task 027 — simulated fees, from Task 016's versioned schedule: the
 * version in force at the fill, the contract's fee type (Task 013), and
 * the maker or taker rate. Each fill level is its own match and is
 * rounded on its own, exactly as Task 016 does for a real order. Pure.
 */

import { fillFee, type OrderType } from "../costs/fees.ts";
import { paramsFor, scheduleAt, type FeeParams, type FeeVersion } from "../costs/schedule.ts";
import { micro, num, type Micro } from "../pnl/dec.ts";

export type FeeRules =
  | { ok: true; params: FeeParams; version: number }
  | { ok: false; reason: string };

/**
 * @param versions every known fee schedule version of the venue
 * @param feeType the contract's fee schedule reference, or null when unknown
 * @param t when the fill happens
 */
export function feeRulesAt(
  versions: readonly FeeVersion[],
  feeType: string | null,
  t: number,
): FeeRules {
  const v = scheduleAt(versions, t);
  if (!v) return { ok: false, reason: "no fee schedule in force" };
  const p = paramsFor(v, feeType);
  return p.ok
    ? { ok: true, params: p.params, version: v.version }
    : { ok: false, reason: p.reason };
}

/**
 * The fee on one fill level, in exact millionths.
 * @param p the fee parameters in force
 * @param quantity contracts
 * @param price the fill price
 * @param liquidity taker or maker
 */
export function simulatedFee(
  p: FeeParams,
  quantity: Micro,
  price: Micro,
  liquidity: OrderType,
): Micro {
  // Task 016 rounds to the schedule's decimals (five), so the result is an exact millionth
  return micro(fillFee(p, num(quantity), num(price), liquidity));
}
