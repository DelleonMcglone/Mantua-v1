/**
 * Task 027 — test-only seeding of the stored market data the paper engine
 * reads: one recorded Polymarket moneyline contract (the Task 013
 * fixture, its four unconfirmed payout fields filled for the test), its
 * mapping, an open status, books, trades, heartbeats and a settlement.
 * Never imported by production code.
 */

import type { DB } from "../../db/client.ts";
import { contractSettlements, contractSpecVersions } from "../../db/schema/contract-spec.ts";
import { venueBookSnapshots, venueTrades } from "../../db/schema/venue-data-books.ts";
import {
  venueContractMappings,
  venueContracts,
  venueContractStatus,
} from "../../db/schema/venue-data-contracts.ts";
import { venueFeedHeartbeats } from "../../db/schema/venue-data-feed.ts";
import { input } from "../contract-spec/extract-fake.ts";
import type { ContractSpec } from "../contract-spec/model.ts";
import { extractPolymarketSpec } from "../contract-spec/polymarket-extract.ts";
import { CONTRACTS } from "../venue-data/feed-fake.ts";
import { testWipe } from "../test-wipe.ts";

export const WIPE = testWipe(
  [
    "trade_preview_decisions",
    "trade_previews",
    "paper_sim_runs",
    "paper_sim_fills",
    "paper_sim_cancel_requests",
    "paper_sim_order_rests",
    "paper_sim_order_events",
    "paper_sim_orders",
    "paper_sim_accounts",
    "ledger_events",
    "portfolio_accounts",
    "portfolio_fx_rates",
    "reconciliation_runs",
    "reconciliation_issues",
    "portfolio_audit_log",
    "pnl_records",
    "exposure_snapshots",
    "risk_status_snapshots",
    "venue_book_snapshots",
    "venue_top_of_book",
    "venue_trades",
    "venue_contract_status",
    "venue_feed_heartbeats",
    "venue_contract_mappings",
    "venue_contracts",
    "contract_spec_versions",
    "contract_settlements",
  ],
  { cascade: true },
);

const K = CONTRACTS.find((c) => c.marketKind === "moneyline") ?? CONTRACTS[0];
export const CID = K.contractId;
const TERMS = "2026-11-01";
const known = <T>(value: T) => ({
  status: "known" as const,
  value,
  source: "owner_confirmed" as const,
  note: "test",
});

/** The contract, its mapping, a complete spec from `from`, and an open status. */
export async function seedContract(db: DB, from: number): Promise<void> {
  const s: ContractSpec = extractPolymarketSpec(input("moneyline", K.outcomeLabel));
  s.edge.venueChange = known("stands");
  s.edge.forfeit = known("per the official result");
  s.edge.scoreCorrection = known("before settlement only");
  s.settlement.payoutPerContractUsd = known(1);
  await db.insert(venueContracts).values({
    venue: "polymarket",
    contractId: CID,
    eventId: K.eventId,
    marketId: K.marketId,
    title: K.title,
    marketKind: K.marketKind,
    outcomeLabel: K.outcomeLabel,
    rawWording: K.rawWording,
    startsAt: K.startsAt === null ? null : new Date(K.startsAt),
    homeName: K.home.name,
    homeAlias: K.home.alias,
    awayName: K.away.name,
    awayAlias: K.away.alias,
    tickSize: "0.01",
    minOrderSize: "5",
    termsEffectiveDate: TERMS,
  });
  await db.insert(venueContractMappings).values({
    venue: "polymarket",
    contractId: CID,
    status: "mapped",
    canonicalGameId: s.identity.canonicalGameId,
    outcome: s.identity.outcome,
    templateId: "T1",
    template: "test",
  });
  await db.insert(contractSpecVersions).values({
    venue: "polymarket",
    contractId: CID,
    version: 1,
    validFrom: new Date(from),
    rawHash: s.provenance.rawHash,
    spec: s,
    complete: true,
    missing: [],
    reviewStatus: "initial",
  });
  await status(db, from, "open");
}

export const status = (db: DB, at: number, s: string) =>
  db.insert(venueContractStatus).values({
    venue: "polymarket",
    contractId: CID,
    status: s,
    observedAt: new Date(at),
    termsEffectiveDate: TERMS,
  });
export const heartbeat = (db: DB, at: number, stale: string[] = []) =>
  db.insert(venueFeedHeartbeats).values({
    venue: "polymarket",
    at: new Date(at),
    connected: true,
    contracts: 1,
    fresh: stale.length ? 0 : 1,
    staleContractIds: stale,
  });
export const book = (db: DB, at: number, bids: [string, string][], asks: [string, string][]) =>
  db.insert(venueBookSnapshots).values({
    venue: "polymarket",
    contractId: CID,
    marketId: K.marketId,
    venueTs: new Date(at),
    receivedAt: new Date(at),
    source: "stream",
    bids,
    asks,
    termsEffectiveDate: TERMS,
  });
export const trade = (db: DB, at: number, price: string, size: string) =>
  db.insert(venueTrades).values({
    venue: "polymarket",
    contractId: CID,
    venueTs: new Date(at),
    receivedAt: new Date(at),
    price,
    priceNative: price,
    size,
    termsEffectiveDate: TERMS,
  });
export const settle = (db: DB, at: number, payout: string) =>
  db.insert(contractSettlements).values({
    venue: "polymarket",
    contractId: CID,
    settledAt: new Date(at),
    observedAt: new Date(at),
    actualPayout: payout,
    predictedReason: "test",
    delayHours: "1",
    judgedForTime: false,
    flags: [],
    statuses: [],
  });
