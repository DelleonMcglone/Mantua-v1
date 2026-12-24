/**
 * Task 016 — the venue's trading fee for an order, from the schedule in
 * force. Polymarket's documented formula, per fill:
 *
 *   fee = shares × rate × p × (1 − p)      (USDC, taker only)
 *
 * rounded to the schedule's decimals (5), with anything under the smallest
 * fee (0.00001) charged as zero. A maker pays the maker rate (0). Rates
 * and rounding always come from the schedule version, never from code.
 * A schedule with a rounding rule this file does not apply (Kalshi's
 * recorded "up") has no fee here, and `feeParamsProblem` says so. Only
 * `estimateCosts` and market-intel's `compareVenues` ask it, and report the
 * fee as not computable. These compute a fee without asking, so a round-up
 * schedule given to them is rounded to nearest: `hurdle.ts`,
 * `ledger/mark-read.ts`, `paper-trading/fees.ts`, `venue-data/quote-at.ts`
 * and `external-exec-sim/units.ts`. `aggregator/venue-fees.ts` does not ask
 * either; it applies the round-up itself. Pure.
 */

import type { Fill } from "../venue-data/executable.ts";
import type { FeeParams } from "./schedule.ts";

export type OrderType = "taker" | "maker";

/** A dollar amount or a rate a fee can be computed from: a finite number, not negative. */
const amount = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
/** Every number of a fee type's parameters (the exponent is `paramsFor`'s to check). */
const FEE_NUMBERS = ["takerRate", "makerRate", "roundDecimals", "minFeeUsd"] as const;
const MAX_FEE_DECIMALS = 12;

/**
 * Why a fee cannot be computed from a schedule's parameters.
 * @param p the fee parameters in force
 * @returns the reason, or null when `orderFee` can be used
 */
export function feeParamsProblem(p: FeeParams): string | null {
  const rounding = (p as { rounding?: unknown }).rounding;
  if (rounding !== undefined)
    return `the schedule rounds fees ${JSON.stringify(rounding)}, a rule the costs module's order fee does not apply`;
  const bad: string[] = FEE_NUMBERS.filter((k) => !amount((p as Partial<FeeParams>)[k]));
  const decimals: unknown = p.roundDecimals;
  if (amount(decimals) && !(Number.isInteger(decimals) && decimals <= MAX_FEE_DECIMALS))
    bad.push("roundDecimals");
  return bad.length > 0
    ? `fee parameter missing, not a number or negative: ${bad.join(", ")}`
    : null;
}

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
