/**
 * Task 012 (D-164) — one Polymarket market-channel frame as normalized
 * events. A frame is the text `PONG` (heartbeat reply), one JSON message
 * or a JSON array of messages. Message types read: `book`,
 * `price_change`, `last_trade_price`, `tick_size_change`, `best_bid_ask`,
 * `market_resolved`; anything else is counted and ignored. A message
 * without a millisecond timestamp, or with a price outside [0, 1], is
 * reported as malformed and never becomes a price.
 */

import { parseProb, parseSize } from "../units.ts";
import { parseClobBook } from "./book.ts";
import { priceChanges, type ParsedFrame } from "./ws-price-change.ts";

export type { ParsedFrame } from "./ws-price-change.ts";

type Json = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const ms = (v: unknown): number | null => {
  const n = Number(str(v) ?? NaN);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const prob = (v: unknown): number | null => {
  const s = str(v);
  return s === null ? null : parseProb(s);
};

function one(m: Json, at: number, out: ParsedFrame): void {
  const type = m["event_type"];
  const id = str(m["asset_id"]);
  const ts = ms(m["timestamp"]);
  if (type === "book") {
    const snapshot = parseClobBook(m, at);
    if (snapshot) out.events.push({ type: "book", snapshot });
    else out.malformed.push("book");
  } else if (type === "price_change") {
    priceChanges(m, at, out);
  } else if (type === "last_trade_price") {
    const native = str(m["price"]);
    const p = native === null ? null : parseProb(native);
    if (!id || ts === null || native === null || p === null) out.malformed.push("last_trade_price");
    else {
      const size = parseSize(str(m["size"]) ?? "");
      out.events.push({
        type: "trade",
        contractId: id,
        price: p,
        native,
        sizeContracts: size,
        venueTs: ts,
        receivedAt: at,
      });
    }
  } else if (type === "tick_size_change") {
    const tick = Number(str(m["new_tick_size"]) ?? NaN);
    if (!id || ts === null || !(tick > 0)) out.malformed.push("tick_size_change");
    else
      out.events.push({
        type: "tick",
        contractId: id,
        tickSize: tick,
        venueTs: ts,
        receivedAt: at,
      });
  } else if (type === "best_bid_ask") {
    if (!id || ts === null) out.malformed.push("best_bid_ask");
    else {
      out.events.push({
        type: "top",
        contractId: id,
        bestBid: prob(m["best_bid"]),
        bestAsk: prob(m["best_ask"]),
        venueTs: ts,
        receivedAt: at,
      });
    }
  } else if (type === "market_resolved") {
    const ids = Array.isArray(m["assets_ids"]) ? (m["assets_ids"] as unknown[]).map(str) : [];
    const winner = str(m["winning_asset_id"]);
    if (ts === null || !winner || ids.length === 0 || ids.some((x) => x === null)) {
      out.malformed.push("market_resolved");
    } else {
      for (const x of ids as string[]) {
        out.events.push({
          type: "settled",
          contractId: x,
          result: x === winner ? "yes" : "no",
          venueTs: ts,
          receivedAt: at,
        });
      }
    }
  } else out.ignored += 1;
}

/**
 * Parse one frame.
 * @param text the frame's text
 * @param receivedAt our receive time, unix ms
 * @returns events, malformed message types, the ignored count and whether it was a PONG
 */
export function parseMarketFrame(text: string, receivedAt: number): ParsedFrame {
  const out: ParsedFrame = { events: [], malformed: [], ignored: 0, pong: false };
  if (text.trim() === "PONG") return { ...out, pong: true };
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { ...out, malformed: ["not_json"] };
  }
  const messages = Array.isArray(body) ? body : [body];
  for (const m of messages) {
    if (m !== null && typeof m === "object") one(m as Json, receivedAt, out);
    else out.malformed.push("not_object");
  }
  return out;
}
