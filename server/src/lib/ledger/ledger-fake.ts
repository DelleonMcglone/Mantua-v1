/**
 * Task 022 — hand-built ledgers for tests. Anonymized: no real account,
 * address or venue record appears here.
 */

import type { Account, LedgerEvent } from "./types.ts";

export const T0 = Date.parse("2026-11-20T12:00:00Z");
export const HOUR = 3_600_000;
export const PAPER: Account = {
  id: "paper-1",
  type: "paper",
  venue: "polymarket",
  currency: "USD",
  label: "Paper",
};
export const LIVE: Account = {
  id: "live-1",
  type: "live",
  venue: "polymarket",
  currency: "USDC",
  label: "Live",
};

let next = 1;
/** One stored event; `id` and times count up unless given. */
export function ev(over: Partial<LedgerEvent> & Pick<LedgerEvent, "type" | "amount">): LedgerEvent {
  const id = over.id ?? next++;
  return {
    id,
    accountId: PAPER.id,
    venue: "polymarket",
    contractId: null,
    side: null,
    quantity: null,
    price: null,
    currency: "USD",
    venueTime: T0 + id * 60_000,
    recordedAt: T0 + id * 60_000 + 5_000,
    source: "paper",
    venueRecordId: `rec-${String(id)}`,
    reverses: null,
    estimated: false,
    note: null,
    links: null,
    ...over,
  };
}
export const buy = (
  contractId: string,
  quantity: number,
  price: number,
  over: Partial<LedgerEvent> = {},
): LedgerEvent =>
  ev({
    type: "fill",
    side: "buy",
    contractId,
    quantity,
    price,
    amount: -quantity * price,
    ...over,
  });
export const sell = (
  contractId: string,
  quantity: number,
  price: number,
  over: Partial<LedgerEvent> = {},
): LedgerEvent =>
  ev({
    type: "fill",
    side: "sell",
    contractId,
    quantity,
    price,
    amount: quantity * price,
    ...over,
  });
export const fee = (
  contractId: string,
  side: "buy" | "sell",
  amount: number,
  over: Partial<LedgerEvent> = {},
): LedgerEvent => ev({ type: "fee", side, contractId, amount, ...over });
