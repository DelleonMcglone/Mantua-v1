/**
 * Task 027 — how much of an order the account can carry at a price: a
 * buy is capped by the paper cash left after the fill's fee, a market buy
 * also by what it reserved when the limits were checked, a sell by the
 * contracts held (no short sales). Capped quantities are whole
 * hundredths of a contract, the venue's size step. Pure.
 */

import { mul, SCALE, ZERO, type Micro } from "../pnl/dec.ts";
import { simulatedFee } from "./fees.ts";
import { heldKey, type EngineState } from "./state.ts";
import type { WorkingOrder } from "./types.ts";

/** A hundredth of a contract. */
export const LOT: Micro = 10_000n;
export const toLot = (q: Micro): Micro => (q / LOT) * LOT;

/**
 * @param s the engine state
 * @param o the order
 * @param price the fill price
 * @param want contracts wanted
 * @param liquidity taker or maker (the fee rate)
 * @param t when
 * @returns the contracts the account can fill at that price
 */
export function cap(
  s: EngineState,
  o: WorkingOrder,
  price: Micro,
  want: Micro,
  liquidity: "taker" | "maker",
  t: number,
): Micro {
  if (o.side === "sell") {
    const held = s.held.get(heldKey(o.accountId, o.contractId)) ?? ZERO;
    return held < want ? held : want;
  }
  const all = s.cash.get(o.accountId) ?? ZERO;
  const budget = o.budget === undefined ? all : (o.budget ?? ZERO);
  const cash = budget < all ? budget : all;
  const rules = s.fees(o.contractId, t);
  const cost = (q: Micro) =>
    mul(q, price) + (rules.ok ? simulatedFee(rules.params, q, price, liquidity) : ZERO);
  if (cost(want) <= cash) return want;
  if (cash <= ZERO || price <= ZERO) return ZERO;
  let q = toLot((cash * SCALE) / price);
  while (q > ZERO && cost(q) > cash) q -= LOT;
  return q < want ? q : want;
}
