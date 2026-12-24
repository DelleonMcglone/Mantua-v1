/**
 * Exact units for the execution simulation, and the one place a fee is
 * computed: always by the Task 016 costs module (`costs/fees.ts`) from fee
 * parameters given as data. No fee formula is written here.
 */

import { fillFee, feeParamsProblem, type OrderType } from "../costs/fees.ts";
import type { FeeParams } from "../costs/schedule.ts";
import type { OrderBook } from "../venue-data/model.ts";
import { roundP } from "../venue-data/units.ts";
import type { Level, Micro } from "./types.ts";

/** One dollar (a price of 1) in millionths. */
export const PRICE_SCALE = 1_000_000n;
/** Quantities above this are refused: the costs module takes a double. */
export const MAX_QTY = 1_000_000_000n;

/** A probability (six decimals, `venue-data/units.ts`) as an integer price. */
export const toMicro = (prob: number): Micro => BigInt(Math.round(roundP(prob) * 1e6));

/** An integer price as the probability the venue-data model holds. */
export const fromMicro = (m: Micro): number => Number(m) / 1e6;

/** Dollars (millionths) for whole contracts at a price: exact. */
export const notionalMicro = (priceMicro: Micro, qty: bigint): Micro => priceMicro * qty;

/**
 * The venue fee on one fill, from the costs module.
 * @param p the fee parameters in force (data from a fee schedule version)
 * @param qty whole contracts filled
 * @param priceMicro the fill price
 * @param orderType taker or maker
 * @returns the fee in millionths of a dollar
 */
export function feeMicro(
  p: FeeParams,
  qty: bigint,
  priceMicro: Micro,
  orderType: OrderType,
): Micro {
  if (qty < 0n || qty > MAX_QTY) throw new Error("feeMicro: quantity out of range");
  if (qty === 0n) return 0n;
  return BigInt(Math.round(fillFee(p, Number(qty), fromMicro(priceMicro), orderType) * 1e6));
}

/** The lot the highest-fee search compares prices with: large, so that no price differs only by rounding. */
const PEAK_LOT = Number(MAX_QTY);

/**
 * The most a buy can cost with fees, however it fills: its whole quantity at
 * its limit, plus the highest fee the venue could charge for that quantity at
 * any price up to the limit. The two need not be the same price: a sports fee
 * is highest in the middle of the price range, below a high limit. Used by the
 * router's exposure check and by the executor's policy limits.
 *
 * The highest fee is found by search on the costs module's own fee, which has
 * one peak over the price (a test compares the search with every price). Each
 * contract may be a fill of its own and a fee is rounded per fill, so one
 * rounding's worth is added for each contract.
 * @param p the fee parameters in force
 * @param qty whole contracts still to fill
 * @param limitMicro the highest price a fill can have
 * @throws when the fee parameters do not give a fee the costs module can compute
 */
export function worstBuyMicro(p: FeeParams, qty: bigint, limitMicro: Micro): Micro {
  const problem = feeParamsProblem(p);
  if (problem !== null) throw new Error(problem);
  if (qty < 0n || qty > MAX_QTY) throw new Error("worstBuyMicro: quantity out of range");
  if (limitMicro <= 0n || limitMicro >= PRICE_SCALE)
    throw new Error("worstBuyMicro: price out of range");
  if (qty === 0n) return 0n;
  // Without the schedule's minimum, which only ever makes a small fee zero.
  const fine: FeeParams = { ...p, minFeeUsd: 0, roundDecimals: 6 };
  const highest = (type: OrderType): number => {
    let lo = 1;
    let hi = Number(limitMicro);
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (fillFee(fine, PEAK_LOT, mid / 1e6, type) < fillFee(fine, PEAK_LOT, (mid + 1) / 1e6, type))
        lo = mid + 1;
      else hi = mid;
    }
    return fillFee(fine, Number(qty), lo / 1e6, type) * 1e6;
  };
  const fee = Math.ceil(Math.max(highest("taker"), highest("maker"))) + 1;
  const rounding = Math.ceil(10 ** (6 - p.roundDecimals) / 2) + 1;
  if (!Number.isSafeInteger(fee)) throw new Error("worstBuyMicro: the fee is out of range");
  return notionalMicro(limitMicro, qty) + BigInt(fee) + qty * BigInt(rounding);
}

/**
 * A venue-data book as integer levels. Sizes are floored to whole contracts.
 * @param book bids highest first, asks lowest first
 */
export function levelsFromBook(book: OrderBook): { bids: Level[]; asks: Level[] } {
  const conv = (ls: OrderBook["bids"]): Level[] =>
    ls
      .map((l) => ({ priceMicro: toMicro(l.price.prob), qty: BigInt(Math.floor(l.sizeContracts)) }))
      .filter((l) => l.qty > 0n);
  return { bids: conv(book.bids), asks: conv(book.asks) };
}

export const minBig = (a: bigint, b: bigint): bigint => (a < b ? a : b);
