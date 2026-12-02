/**
 * Task 027 — test helpers for the fill engine: settings version 1, a
 * Polymarket-style fee rule (taker 0.05 × p × (1 − p), maker free), a
 * one-cent tick, books and orders written as plain decimals.
 */

import { FORMULA, type FeeParams } from "../costs/schedule.ts";
import { micro, type Micro } from "../pnl/dec.ts";
import { exactBook } from "./book.ts";
import type { MarketEvent } from "./engine.ts";
import { emptyImpact } from "./impact.ts";
import { readSimSettings } from "./settings.ts";
import { heldKey, type EngineState, type StoredBook } from "./state.ts";
import type { WorkingOrder } from "./types.ts";

export const T0 = Date.parse("2026-11-29T18:00:00Z");
export const C = "tok-yes";
export const FEES: FeeParams = {
  formula: FORMULA,
  takerRate: 0.05,
  exponent: 1,
  takerOnly: true,
  makerRate: 0,
  roundDecimals: 5,
  minFeeUsd: 0.00001,
};
export const SETTINGS = readSimSettings().versions[0].settings;

/** A stored book from `[[price, size], …]` decimals. */
export function stored(at: number, bids: [string, string][], asks: [string, string][]): StoredBook {
  return {
    receivedAt: at,
    venueTs: at,
    hash: null,
    source: "stream",
    bids,
    asks,
    book: exactBook(bids, asks),
  };
}
export const bookAt = (
  at: number,
  bids: [string, string][],
  asks: [string, string][],
): MarketEvent => ({
  kind: "book",
  at,
  contractId: C,
  book: stored(at, bids, asks),
});
export const beat = (at: number, stale: string[] = []): MarketEvent => ({
  kind: "heartbeat",
  at,
  staleContractIds: stale,
});
export const trade = (at: number, id: number, price: string, size: string | null): MarketEvent => ({
  kind: "trade",
  at,
  contractId: C,
  id,
  price: micro(price),
  size: size === null ? null : micro(size),
});

/** A fresh engine state: the market open, a heartbeat at T0, cash per account. */
export function engine(
  cash: Record<string, string> = { a: "10000" },
  held: Record<string, string> = {},
): EngineState {
  return {
    venue: "polymarket",
    settings: SETTINGS,
    staleMs: 60_000,
    impact: emptyImpact(SETTINGS.impactWindowMs),
    fees: () => ({ ok: true, params: FEES, version: 1 }),
    tick: () => micro("0.01"),
    cash: new Map(Object.entries(cash).map(([k, v]) => [k, micro(v)])),
    held: new Map(Object.entries(held).map(([k, v]) => [heldKey(k, C), micro(v)])),
    markets: new Map([[C, { book: null, status: "open" }]]),
    heartbeat: { at: T0, staleContractIds: [] },
    fills: [],
    transitions: [],
    rests: [],
  };
}

let n = 0;
/** An accepted working order. */
export function order(o: Partial<WorkingOrder> & { quantity?: Micro }): WorkingOrder {
  n += 1;
  return {
    id: `o${String(n)}`,
    accountId: "a",
    contractId: C,
    side: "buy",
    kind: "market",
    quantity: micro("100"),
    limitPrice: null,
    tif: "IOC",
    expiresAt: null,
    links: null,
    previewId: null,
    venue: "polymarket",
    mode: "replay",
    placedAt: T0,
    settingsVersion: 1,
    state: "accepted",
    filled: 0n,
    arrived: false,
    queueAhead: null,
    ...o,
  };
}
