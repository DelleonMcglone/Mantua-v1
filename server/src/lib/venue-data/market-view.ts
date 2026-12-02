/**
 * Task 012 (D-164) — one contract's state at `as_of`, assembled from rows
 * the read layer selected at or before `as_of` (so nothing later is
 * visible). Pure.
 *
 * Staleness at `as_of`: the contract is stale when it has never been
 * priced, when the feed's last heartbeat at or before `as_of` is older
 * than the venue's threshold (the feed was not running or not confirming),
 * or when that heartbeat listed the contract as stale. A stale contract
 * has `top: null`; its last known top is still returned, labelled, with
 * its timestamps. Stale data is never shown as current.
 */

import type { MappedOutcome } from "./mapping.ts";
import type { ContractStatus, MarketKind, SettlementResult, VenueId } from "./model.ts";
import { roundP } from "./units.ts";

export interface ContractInputs {
  contract: {
    venue: VenueId;
    contractId: string;
    marketId: string;
    eventId: string;
    marketKind: MarketKind;
    outcomeLabel: string;
    line: number | null;
    title: string;
  };
  mapping: {
    status: string;
    canonicalGameId: string | null;
    outcome: MappedOutcome | null;
    flags: string[];
    reasons: string[];
  };
  top: {
    venueTs: number;
    receivedAt: number;
    bestBid: number | null;
    bestAsk: number | null;
    bidSize: number | null;
    askSize: number | null;
  } | null;
  trade: {
    venueTs: number;
    receivedAt: number;
    price: number;
    native: string;
    size: number | null;
  } | null;
  status: { status: string; result: string | null; observedAt: number } | null;
  stats: {
    observedAt: number;
    volume24hUsd: number | null;
    volumeTotalUsd: number | null;
    openInterest: number | null;
    tradeCount: number | null;
    liquidityUsd: number | null;
  } | null;
  heartbeat: { at: number; staleContractIds: string[] } | null;
}

export interface TopView {
  bestBid: number | null;
  bestAsk: number | null;
  mid: number | null;
  spread: number | null;
  bidSize: number | null;
  askSize: number | null;
  venueTs: number;
  receivedAt: number;
}

export interface ContractView {
  contract: ContractInputs["contract"];
  mapping: ContractInputs["mapping"];
  status: ContractStatus | null;
  settlement: SettlementResult | null;
  stale: boolean;
  staleReasons: string[];
  top: TopView | null;
  lastKnownTop: TopView | null;
  lastTrade: { price: number; native: string; size: number | null; venueTs: number } | null;
  stats: ContractInputs["stats"];
}

function topView(t: NonNullable<ContractInputs["top"]>): TopView {
  const both = t.bestBid !== null && t.bestAsk !== null;
  return {
    bestBid: t.bestBid,
    bestAsk: t.bestAsk,
    mid: both ? roundP(((t.bestBid ?? 0) + (t.bestAsk ?? 0)) / 2) : null,
    spread: both ? roundP((t.bestAsk ?? 0) - (t.bestBid ?? 0)) : null,
    bidSize: t.bidSize,
    askSize: t.askSize,
    venueTs: t.venueTs,
    receivedAt: t.receivedAt,
  };
}

/**
 * One contract at `as_of`.
 * @param i rows already selected at or before `as_of`
 * @param asOf unix ms
 * @param staleMs the venue's staleness threshold
 */
export function contractView(i: ContractInputs, asOf: number, staleMs: number): ContractView {
  const reasons: string[] = [];
  if (i.top === null) reasons.push("no_price");
  if (i.heartbeat === null || asOf - i.heartbeat.at > staleMs) reasons.push("feed_not_confirmed");
  else if (i.heartbeat.staleContractIds.includes(i.contract.contractId)) reasons.push("book_stale");
  const last = i.top === null ? null : topView(i.top);
  return {
    contract: i.contract,
    mapping: i.mapping,
    status: (i.status?.status ?? null) as ContractStatus | null,
    settlement: (i.status?.result ?? null) as SettlementResult | null,
    stale: reasons.length > 0,
    staleReasons: reasons,
    top: reasons.length > 0 ? null : last,
    lastKnownTop: last,
    lastTrade: i.trade && {
      price: i.trade.price,
      native: i.trade.native,
      size: i.trade.size,
      venueTs: i.trade.venueTs,
    },
    stats: i.stats,
  };
}
