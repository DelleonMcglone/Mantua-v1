/**
 * Task 012 (D-164) — Polymarket CLOB `GET /book` / `POST /books` and the
 * websocket `book` message as a `BookSnapshot`. Both carry the same fields:
 * `market`, `asset_id`, `timestamp` (unix ms, a string), `hash`, `bids`,
 * `asks`; REST adds `tick_size` and `last_trade_price`. The venue sorts
 * each side best-last; the model is best-first. One invalid level rejects
 * the whole book (a partial book would understate depth), and a book
 * without a timestamp is not a snapshot at all. REST's `last_trade_price`
 * is dropped: it carries no trade time, and the book's timestamp is not
 * the trade's. Trades come from the stream's `last_trade_price` events.
 */

import { makeBook } from "../book.ts";
import type { BookLevel, BookSnapshot } from "../model.ts";
import { level } from "../units.ts";

type Json = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

function levels(v: unknown): BookLevel[] | null {
  if (!Array.isArray(v)) return null;
  const out: BookLevel[] = [];
  for (const raw of v as Json[]) {
    const p = str(raw["price"]);
    const s = str(raw["size"]);
    const l = p !== null && s !== null ? level(p, s) : null;
    if (l === null) return null;
    out.push(l);
  }
  return out;
}

/**
 * Parse one Polymarket book.
 * @param b the book object (REST or websocket `book` event)
 * @param receivedAt our receive time, unix ms
 * @returns the snapshot, or null when ids, timestamp or any level is invalid
 */
export function parseClobBook(b: Json, receivedAt: number): BookSnapshot | null {
  const marketId = str(b["market"]);
  const contractId = str(b["asset_id"]);
  const ts = Number(str(b["timestamp"]) ?? NaN);
  const bids = levels(b["bids"]);
  const asks = levels(b["asks"]);
  if (!marketId || !contractId || !Number.isFinite(ts) || ts <= 0 || !bids || !asks) return null;
  const tick = Number(str(b["tick_size"]) ?? NaN);
  return {
    venue: "polymarket",
    marketId,
    contractId,
    book: makeBook(bids, asks),
    venueTs: ts,
    receivedAt,
    seq: null,
    hash: str(b["hash"]),
    tickSize: Number.isFinite(tick) && tick > 0 ? tick : null,
    lastTrade: null,
  };
}
