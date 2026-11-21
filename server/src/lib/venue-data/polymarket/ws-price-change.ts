/**
 * Task 012 (D-164) — Polymarket `price_change` messages as level events.
 * Each change carries the level's new aggregate size (0 removes it), the
 * side (`BUY` = bid, `SELL` = ask) and, when the venue includes them, its
 * best bid and ask after the change, which the live book uses as a check
 * in place of the sequence numbers Polymarket does not send.
 */

import type { VenueEvent } from "../adapter.ts";
import { parseProb, parseSize } from "../units.ts";

type Json = Record<string, unknown>;

export interface ParsedFrame {
  events: VenueEvent[];
  malformed: string[];
  ignored: number;
  pong: boolean;
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const ms = (v: unknown): number | null => {
  const n = Number(str(v) ?? NaN);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const prob = (v: unknown): number | null => {
  const s = str(v);
  return s === null ? null : parseProb(s);
};

/**
 * Append one `price_change` message's level events to a frame.
 * @param m the message
 * @param at our receive time, unix ms
 * @param out the frame being built (mutated)
 */
export function priceChanges(m: Json, at: number, out: ParsedFrame): void {
  const ts = ms(m["timestamp"]);
  const changes = Array.isArray(m["price_changes"]) ? (m["price_changes"] as Json[]) : [];
  for (const c of changes) {
    const id = str(c["asset_id"]);
    const native = str(c["price"]);
    const p = native === null ? null : parseProb(native);
    const size = parseSize(str(c["size"]) ?? "");
    const side = c["side"] === "BUY" ? "bid" : c["side"] === "SELL" ? "ask" : null;
    if (ts === null || !id || native === null || p === null || size === null || !side) {
      out.malformed.push("price_change");
      continue;
    }
    out.events.push({
      type: "level",
      contractId: id,
      side,
      price: p,
      native,
      sizeContracts: size,
      venueTs: ts,
      receivedAt: at,
      expectBestBid: prob(c["best_bid"]),
      expectBestAsk: prob(c["best_ask"]),
    });
  }
}
