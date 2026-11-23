/**
 * Task 027 — when a resting limit order fills. Only on a current book in
 * an open market, and always at the order's own price, as a maker:
 *
 *   - **Trade through:** a trade at a better price for us than the limit
 *     (below a buy's price, above a sell's) fills up to that trade's size.
 *   - **Trade at the limit:** fills only the settings' share of the trade's
 *     size, for the queue ahead of us at that price.
 *   - **Price clearly past:** the other side of the book moved at least
 *     the settings' ticks through the limit; fills up to the depth there.
 *   - **A touch** (the other side reaching the limit, no trade) never fills.
 *
 * Trade volume and book depth one paper order used are not available to
 * the next (own impact). A trade without a size fills nothing. Orders on
 * a contract are tried in the order they were placed. Pure.
 */

import { micro, SCALE, ZERO, type Micro } from "../pnl/dec.ts";
import { walk } from "./book.ts";
import { cap, toLot } from "./caps.ts";
import { tradeLeft } from "./impact.ts";
import { remaining } from "./lifecycle.ts";
import { applyFill, cfg, staleReasons, type EngineState } from "./state.ts";
import type { WorkingOrder } from "./types.ts";

const min = (a: Micro, b: Micro): Micro => (a < b ? a : b);
const usable = (s: EngineState, o: WorkingOrder, t: number): boolean =>
  s.markets.get(o.contractId)?.status === "open" && staleReasons(s, o.contractId, t).length === 0;

/**
 * A trade on the order's contract.
 * @param s the engine state
 * @param o a resting order
 * @param tr the trade: its stored id, price, size (null when the venue gave none) and time
 */
export function onTrade(
  s: EngineState,
  o: WorkingOrder,
  tr: { id: number; price: Micro; size: Micro | null; at: number },
): void {
  const limit = o.limitPrice;
  if (limit === null || tr.size === null || !usable(s, o, tr.at)) return;
  const through = o.side === "buy" ? tr.price < limit : tr.price > limit;
  const atLimit = tr.price === limit;
  if (!through && !atLimit) return;
  const left = tradeLeft(s.impact, tr.id, tr.size);
  const share = micro(cfg(s, o).atLimitFillShare);
  const offered = through ? left : toLot((left * share) / SCALE);
  const want = min(remaining(o), offered);
  const q = cap(s, o, limit, want, "maker", tr.at);
  if (q <= ZERO) return;
  applyFill(s, o, {
    at: tr.at,
    price: limit,
    quantity: q,
    liquidity: "maker",
    rule: through ? "trade_through" : "at_limit_share",
    took: null,
    tradeId: tr.id,
    bookReceivedAt: null,
  });
}

/**
 * A new book on the order's contract.
 * @param s the engine state
 * @param o a resting order
 * @param t the book's receive time
 */
export function onBook(s: EngineState, o: WorkingOrder, t: number): void {
  const limit = o.limitPrice;
  const tick = s.tick(o.contractId);
  const book = s.markets.get(o.contractId)?.book;
  if (limit === null || tick === null || !book || !usable(s, o, t)) return;
  const margin = tick * BigInt(cfg(s, o).clearPastTicks);
  const past = o.side === "buy" ? limit - margin : limit + margin;
  const levels = walk(book.book, o.side, remaining(o), past, s.impact, o.contractId, t);
  for (const l of levels) {
    const q = cap(s, o, limit, l.quantity, "maker", t);
    if (q <= ZERO) return;
    applyFill(s, o, {
      at: t,
      price: limit,
      quantity: q,
      liquidity: "maker",
      rule: "price_past",
      took: { side: o.side === "buy" ? "ask" : "bid", price: l.price },
      tradeId: null,
      bookReceivedAt: book.receivedAt,
    });
    if (q < l.quantity) return;
  }
}
