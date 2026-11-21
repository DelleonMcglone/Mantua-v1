/**
 * Task 013 — the contract specification: what a venue contract pays for,
 * field by field, each with its source and status. A field is `known`
 * (with a value and a source) or `unknown` (with a note saying why). An
 * unknown field is never filled with a default; when it affects payout the
 * contract is not spec complete and goes to the review queue.
 *
 * Sources (the brief's three): a venue API field, a sentence parsed from
 * the rules text, or the owner's confirmation (with a decision id).
 */

import type { MappedOutcome } from "../venue-data/mapping.ts";
import type { MarketKind, VenueId } from "../venue-data/model.ts";

export type FieldSource = "venue_api" | "rules_text" | "owner_confirmed";

export type Field<T> =
  | { status: "known"; value: T; source: FieldSource; note: string | null }
  | { status: "unknown"; value: null; source: null; note: string };

/** What the YES side of a contract pays in a scenario, per $1 contract. */
export type Payout =
  | { kind: "pays"; yes: number }
  | { kind: "void"; refund: "cost" | "mid" | "other" }
  | { kind: "not_applicable"; reason: string };

export interface ContractSpec {
  identity: {
    venue: VenueId;
    marketId: string;
    contractId: string;
    canonicalGameId: string | null;
    /** Franchise keys of the game's home and away teams (null when unknown). */
    homeTeamKey: string | null;
    awayTeamKey: string | null;
    outcome: MappedOutcome | null;
    marketKind: MarketKind;
    outcomeLabel: string;
  };
  event: {
    /** What resolves YES, in words taken from the rules. */
    definition: Field<string>;
    overtimeIncluded: Field<boolean>;
    resultSource: Field<string>;
  };
  edge: {
    tie: Field<Payout>;
    /** Deadline text and what YES pays when the game is not played by then. */
    postponement: Field<{ deadline: string; ifNotPlayed: Payout }>;
    cancellation: Field<Payout>;
    abandonment: Field<{ determinedResultStands: boolean; otherwise: Payout }>;
    venueChange: Field<string>;
    forfeit: Field<string>;
    scoreCorrection: Field<string>;
  };
  settlement: {
    mechanism: Field<string>;
    /** Challenge window after a proposal, seconds. */
    challengeSeconds: Field<number>;
    dispute: Field<string>;
    payoutPerContractUsd: Field<number>;
    /** What happens when no outcome applies. */
    noOutcomeHandling: Field<string>;
    /** Settlement later than this after kickoff is late (hours). */
    lateAfterHours: Field<number>;
  };
  trading: {
    tickSize: Field<number>;
    minOrderSize: Field<number>;
    maxOrderSize: Field<number>;
    positionLimit: Field<number>;
    haltRules: Field<string>;
    lastTradingTime: Field<string>;
    /** A reference to the venue's fee rules; fee maths is the transaction-cost task's. */
    feeScheduleRef: Field<string>;
  };
  provenance: {
    /** The rules exactly as published: description, then each clarification. */
    rawText: string;
    sourceUrl: string;
    apiFields: Readonly<Record<string, unknown>>;
    retrievedAt: number;
    /** SHA-256 of `rawText`, hex. */
    rawHash: string;
    /** Sentences of the rules text that match no known pattern: nothing is inferred from them. */
    unrecognized: string[];
  };
}

/** The fields that change what a contract pays. All must be known for "spec complete". */
export const PAYOUT_FIELDS = [
  "event.definition",
  "event.overtimeIncluded",
  "event.resultSource",
  "edge.tie",
  "edge.postponement",
  "edge.cancellation",
  "edge.abandonment",
  "edge.venueChange",
  "edge.forfeit",
  "edge.scoreCorrection",
  "settlement.mechanism",
  "settlement.payoutPerContractUsd",
  "settlement.noOutcomeHandling",
] as const;
export type PayoutField = (typeof PAYOUT_FIELDS)[number];

/** Every field path, for diffs and summaries. */
export type FieldPath = PayoutField | `${"settlement" | "trading"}.${string}`;
