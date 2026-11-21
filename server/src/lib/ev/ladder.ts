/**
 * Task 014 — EV at several sizes against one book, to show how EV falls as
 * the fill walks the book: each requested size, plus the most contracts
 * available at prices within a limit (by default the payout probability:
 * every level that is still worth buying). A size the book cannot fill is
 * reported as a partial fill, with EV on what fills. Pure; prices are
 * always the book walk (Task 012), never the mid.
 */

import { walkBook } from "../venue-data/executable.ts";
import type { OrderBook } from "../venue-data/model.ts";
import { evAtFill, type EvAtFill, type PayoutInputs } from "./formula.ts";

export interface LadderRow {
  label: string;
  requested: number;
  filled: number;
  unfilled: number;
  complete: boolean;
  averagePrice: number | null;
  worstPrice: number | null;
  ev: EvAtFill | null;
}

function row(label: string, book: OrderBook, pay: PayoutInputs, size: number): LadderRow {
  if (size <= 0)
    return {
      label,
      requested: 0,
      filled: 0,
      unfilled: 0,
      complete: false,
      averagePrice: null,
      worstPrice: null,
      ev: null,
    };
  const w = walkBook(book, "buy", size);
  return {
    label,
    requested: size,
    filled: w.filledContracts,
    unfilled: w.unfilledContracts,
    complete: w.complete,
    averagePrice: w.averagePrice,
    worstPrice: w.worstPrice,
    ev:
      w.averagePrice === null
        ? null
        : evAtFill(pay, { averagePrice: w.averagePrice, filledContracts: w.filledContracts }),
  };
}

/**
 * @param book the book of the contract being bought (asks are walked)
 * @param pay its payout probability, void probability and refund rule
 * @param sizes contract counts to evaluate
 * @param priceLimit the highest price worth paying for the "max" row
 * @returns one row per size, then the most available within the limit
 */
export function evLadder(
  book: OrderBook,
  pay: PayoutInputs,
  sizes: readonly number[],
  priceLimit: number,
): LadderRow[] {
  const max = book.asks
    .filter((l) => l.price.prob <= priceLimit)
    .reduce((a, l) => a + l.sizeContracts, 0);
  return [
    ...sizes.map((s) => row(String(s), book, pay, s)),
    row(`max within ${String(priceLimit)}`, book, pay, max),
  ];
}
