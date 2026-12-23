/**
 * Exact units for the execution simulation, and the one place a fee is
 * computed: always by the Task 016 costs module (`costs/fees.ts`) from fee
 * parameters given as data. No fee formula is written here.
 */

import { fillFee, type OrderType } from "../costs/fees.ts";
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
