/**
 * Task 027 — own impact. A paper fill takes no real liquidity, so the
 * venue's next book still shows what the paper order took. For the
 * settings' window after a fill, the depth it took at each price, and the
 * trade volume a resting order claimed, are not available to any later
 * paper order on the same contract, in any paper account of the same
 * mode. Several paper orders therefore cannot all fill at the same good
 * price. Pure; the store seeds it with the window's earlier fills.
 */

import { ZERO, type Micro } from "../pnl/dec.ts";

export interface Taken {
  contractId: string;
  /** The book side taken from: asks for a buy, bids for a sell. */
  side: "ask" | "bid";
  price: Micro;
  quantity: Micro;
  at: number;
}

export interface Impact {
  windowMs: number;
  taken: Taken[];
  /** Contracts of each trade already claimed by paper orders. */
  claimed: Map<number, Micro>;
}

/** @param windowMs the settings' impact window */
export const emptyImpact = (windowMs: number): Impact => ({
  windowMs,
  taken: [],
  claimed: new Map(),
});

/**
 * What a level still offers to a paper order at t.
 * @param i the impact so far
 * @param contractId the contract
 * @param side the book side
 * @param price the level's price
 * @param size the level's displayed size
 * @param t when the paper order meets the level
 */
export function availableAt(
  i: Impact,
  contractId: string,
  side: "ask" | "bid",
  price: Micro,
  size: Micro,
  t: number,
): Micro {
  const used = i.taken
    .filter(
      (x) =>
        x.contractId === contractId &&
        x.side === side &&
        x.price === price &&
        x.at <= t &&
        x.at > t - i.windowMs,
    )
    .reduce((a, x) => a + x.quantity, ZERO);
  return size > used ? size - used : ZERO;
}

/** Record depth a paper fill took. */
export function take(i: Impact, x: Taken): void {
  i.taken.push(x);
}

/**
 * The part of a trade no paper order has claimed yet.
 * @param i the impact so far
 * @param tradeId the venue trade's stored id
 * @param size the trade's size
 */
export function tradeLeft(i: Impact, tradeId: number, size: Micro): Micro {
  const used = i.claimed.get(tradeId) ?? ZERO;
  return size > used ? size - used : ZERO;
}

/** Record trade volume a resting paper order claimed. */
export function claim(i: Impact, tradeId: number, quantity: Micro): void {
  i.claimed.set(tradeId, (i.claimed.get(tradeId) ?? ZERO) + quantity);
}
