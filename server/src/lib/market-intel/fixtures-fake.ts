/**
 * Test-only synthetic fixtures for the market-intel tests: a made-up
 * contract spec, made-up books and a made-up fee schedule. No venue data.
 * Never imported by production code.
 */

import { known, unknown } from "../contract-spec/field.ts";
import type { ContractSpec } from "../contract-spec/model.ts";
import { FORMULA, type FeeVersion } from "../costs/schedule.ts";
import { makeBook } from "../venue-data/book.ts";
import type { OrderBook, VenueId } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import type { ContractTerms } from "./terms.ts";

const VOID = { kind: "void", refund: "cost" } as const;

/** A complete synthetic moneyline spec on the home team. */
export function spec(venue: VenueId, contractId: string): ContractSpec {
  return {
    identity: {
      venue,
      marketId: `market-${contractId}`,
      contractId,
      canonicalGameId: "synthetic-game-1",
      homeTeamKey: "syn:HOM",
      awayTeamKey: "syn:AWY",
      outcome: { kind: "winner", teamKey: "syn:HOM" },
      marketKind: "moneyline",
      outcomeLabel: "Home",
    },
    event: {
      definition: known("the home team wins", "rules_text"),
      overtimeIncluded: known(true, "rules_text"),
      resultSource: known("the league's official result", "rules_text"),
    },
    edge: {
      tie: known({ kind: "pays", yes: 0.5 }, "rules_text"),
      postponement: known({ deadline: "7 days", ifNotPlayed: VOID }, "rules_text"),
      cancellation: known(VOID, "rules_text"),
      abandonment: known({ determinedResultStands: true, otherwise: VOID }, "rules_text"),
      venueChange: known("same rules", "owner_confirmed"),
      forfeit: known("official result", "owner_confirmed"),
      scoreCorrection: known("first reported result", "owner_confirmed"),
    },
    settlement: {
      mechanism: known("operator resolves from the result source", "venue_api"),
      challengeSeconds: unknown("synthetic"),
      dispute: unknown("synthetic"),
      payoutPerContractUsd: known(1, "owner_confirmed"),
      noOutcomeHandling: known("each outcome pays half", "venue_api"),
      lateAfterHours: unknown("synthetic"),
    },
    trading: {
      tickSize: unknown("synthetic"),
      minOrderSize: unknown("synthetic"),
      maxOrderSize: unknown("synthetic"),
      positionLimit: unknown("synthetic"),
      haltRules: unknown("synthetic"),
      lastTradingTime: unknown("synthetic"),
      feeScheduleRef: known(FEE_TYPE, "venue_api"),
    },
    provenance: {
      rawText: "synthetic rules",
      sourceUrl: "",
      apiFields: {},
      retrievedAt: 0,
      rawHash: "",
      unrecognized: [],
    },
  };
}

export const EXPIRY = Date.parse("2027-01-10T23:00:00Z");
export const START = Date.parse("2027-01-10T20:00:00Z");
export const FEE_TYPE = "synthetic_fee";

/** Complete synthetic terms: a two-outcome NFL home-win contract paying USD. */
export function terms(
  venue: VenueId,
  contractId: string,
  over: Partial<Omit<ContractTerms, "spec">> = {},
  edit: (s: ContractSpec) => ContractSpec = (s) => s,
): ContractTerms {
  return {
    spec: edit(spec(venue, contractId)),
    league: "nfl",
    outcomes: "two_way",
    leg: null,
    settlementCurrency: "USD",
    expiryMs: EXPIRY,
    startsAtMs: START,
    ...over,
  };
}

/** The Draw of a three-outcome market: no mapped winner, a level game pays YES in full. */
export const drawSpec = (s: ContractSpec): ContractSpec => ({
  ...s,
  identity: { ...s.identity, outcome: null, outcomeLabel: "Draw" },
  event: { ...s.event, overtimeIncluded: known(false, "rules_text") },
  edge: { ...s.edge, tie: known({ kind: "pays", yes: 1 }, "rules_text") },
});

type Lv = readonly [price: string, size: string];
/** A book from price and size strings. */
export function book(bids: readonly Lv[], asks: readonly Lv[]): OrderBook {
  const lv = ([p, s]: Lv) => {
    const l = level(p, s);
    if (!l) throw new Error("bad level");
    return l;
  };
  return makeBook(bids.map(lv), asks.map(lv));
}

/** Taker fee 5% × contracts × p × (1 − p), five decimals; no other per-trade cost. */
export function feeVersion(over: Partial<FeeVersion> = {}): FeeVersion {
  return {
    version: 1,
    validFrom: 0,
    retrievedAt: 0,
    summary: "synthetic",
    sources: [],
    feeTypes: {
      [FEE_TYPE]: {
        formula: FORMULA,
        takerRate: 0.05,
        exponent: 1,
        takerOnly: true,
        makerRate: 0,
        roundDecimals: 5,
        minFeeUsd: 0.00001,
      },
    },
    other: [
      {
        name: "settlement fee",
        scope: "per_trade",
        usd: 0,
        basis: "synthetic",
        source: "synthetic",
        note: "none",
      },
    ],
    assumptions: [],
    review: "reviewed",
    ...over,
  };
}
