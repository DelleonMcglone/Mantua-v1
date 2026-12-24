/**
 * Task 027 — an order's taker part, when it reaches the venue: the
 * placement time plus the settings' latency. It meets the book as stored
 * at that moment, never the one seen at placement.
 *
 *   - Market closed, or paused, by then: the order ends unfilled.
 *   - Book stale or missing: the order waits for a current book, up to the
 *     settings' wait, then is cancelled. It never fills against stale data.
 *   - Otherwise it walks the book level by level (a limit order only up to
 *     its price), each level less own impact, and capped by paper cash, by
 *     what a market buy reserved when its limits were checked, or by the
 *     contracts held. FOK fills only if all of it can.
 *   - What is left: a market or IOC order cancels it; a GTC or GTD limit
 *     order rests at its price, behind what is already displayed there.
 * Pure.
 */

import { mul, ZERO, type Micro } from "../pnl/dec.ts";
import { takenQuantity, walk } from "./book.ts";
import { cap } from "./caps.ts";
import { simulatedFee } from "./fees.ts";
import { move, remaining } from "./lifecycle.ts";
import { applyFill, staleReasons, type EngineState } from "./state.ts";
import type { WorkingOrder } from "./types.ts";

/** What taking the levels costs a buy, fees included. */
function costOf(
  s: EngineState,
  o: WorkingOrder,
  levels: readonly { price: Micro; quantity: Micro }[],
  t: number,
): Micro {
  const rules = s.fees(o.contractId, t);
  return levels.reduce(
    (a, l) =>
      a +
      mul(l.quantity, l.price) +
      (rules.ok ? simulatedFee(rules.params, l.quantity, l.price, "taker") : ZERO),
    ZERO,
  );
}

/**
 * @param s the engine state
 * @param o an order whose taker part has not run
 * @param t now (at or after its arrival)
 * @param deadline the last moment it may still wait for a current book
 * @returns "wait" when it is waiting for a current book, else "done"
 */
export function arrive(
  s: EngineState,
  o: WorkingOrder,
  t: number,
  deadline: number,
): "wait" | "done" {
  const m = s.markets.get(o.contractId);
  const end = (state: "cancelled" | "expired", why: string) => {
    s.transitions.push(move(o, state, t, why));
    o.arrived = true;
    return "done" as const;
  };
  if (m?.status === "closed" || m?.status === "settled")
    return end("expired", "trading closed before the order reached the book");
  if (m?.status !== "open")
    return end("cancelled", `market ${m?.status ?? "unknown"} when the order arrived`);
  const stale = staleReasons(s, o.contractId, t);
  if (stale.length > 0) {
    if (t < deadline) return "wait";
    return end("cancelled", `no current book within the wait (${stale.join(", ")})`);
  }
  const book = m.book;
  if (!book) return end("cancelled", "no book");
  const limit = o.kind === "limit" ? o.limitPrice : null;
  const levels = walk(book.book, o.side, remaining(o), limit, s.impact, o.contractId, t);
  if (o.tif === "FOK" && takenQuantity(levels) < remaining(o))
    return end("cancelled", "FOK: the book could not fill all of it");
  if (o.tif === "FOK" && o.budget !== undefined && costOf(s, o, levels, t) > (o.budget ?? ZERO))
    return end("cancelled", "FOK: it would cost more than the order reserved");
  for (const l of levels) {
    const q = cap(s, o, l.price, l.quantity, "taker", t);
    if (q <= ZERO) break;
    const side = o.side === "buy" ? "ask" : "bid";
    const ok = applyFill(s, o, {
      at: t,
      price: l.price,
      quantity: q,
      liquidity: "taker",
      rule: "book_walk",
      took: { side, price: l.price },
      tradeId: null,
      bookReceivedAt: book.receivedAt,
    });
    if (!ok) return end("cancelled", "fee rules unavailable at the fill");
    if (q < l.quantity) break;
  }
  o.arrived = true;
  if (remaining(o) === ZERO) return "done";
  if (o.kind === "market" || o.tif === "IOC" || o.tif === "FOK")
    return end("cancelled", `${o.kind === "market" ? "market" : "IOC"}: the rest was cancelled`);
  const own = o.side === "buy" ? book.book.bids : book.book.asks;
  o.queueAhead = own.find((x) => x.price === o.limitPrice)?.size ?? ZERO;
  s.rests.push({ orderId: o.id, at: t, queueAhead: o.queueAhead });
  return "done";
}
