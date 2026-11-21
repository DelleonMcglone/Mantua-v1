/**
 * Task 013 — the full contract spec of a Polymarket NFL contract: event
 * and edge rules from the rules text (`extract-rules.ts`), settlement and
 * trading terms from the API (`extract-terms.ts`), owner confirmations for
 * what neither states, and provenance (the raw text with every
 * clarification, its SHA-256, the API fields, the retrieval time). Pure.
 */

import { createHash } from "node:crypto";
import { teamKeyFromName } from "../odds/team-map.ts";
import type { MappedOutcome } from "../venue-data/mapping.ts";
import type { VenueContract } from "../venue-data/model.ts";
import { confirmationFor, type SpecConfirmation } from "./confirmations.ts";
import { extractedWithConfirmations } from "./extract-confirm.ts";
import { eventAndEdge } from "./extract-rules.ts";
import { settlementAndTrading } from "./extract-terms.ts";
import type { ContractSpec } from "./model.ts";
import { readRules } from "./rules-text.ts";

export interface ExtractInput {
  contract: VenueContract;
  canonicalGameId: string | null;
  outcome: MappedOutcome | null;
  clarifications: readonly { content: string; postedAt: number }[];
  retrievedAt: number;
  confirmations: readonly SpecConfirmation[];
}

/**
 * The rules exactly as published: the description, then each clarification in posting order.
 * @param description the market description
 * @param clarifications the venue's clarifications
 */
export function rawRules(
  description: string,
  clarifications: ExtractInput["clarifications"],
): string {
  const cs = [...clarifications].sort((a, b) => a.postedAt - b.postedAt);
  return [
    description,
    ...cs.map((c) => `Clarification (posted ${new Date(c.postedAt).toISOString()}): ${c.content}`),
  ].join("\n\n");
}

/**
 * Extract a spec.
 * @param i the contract, its Task 012 mapping, clarifications, retrieval time and owner confirmations
 */
export function extractPolymarketSpec(i: ExtractInput): ContractSpec {
  const c = i.contract;
  const rules = readRules(c.rawWording, [c.home.alias, c.away.alias]);
  const rawText = rawRules(c.rawWording, i.clarifications);
  const spec: ContractSpec = {
    identity: {
      venue: c.venue,
      marketId: c.marketId,
      contractId: c.contractId,
      canonicalGameId: i.canonicalGameId,
      homeTeamKey: teamKeyFromName(c.home.name),
      awayTeamKey: teamKeyFromName(c.away.name),
      outcome: i.outcome,
      marketKind: c.marketKind,
      outcomeLabel: c.outcomeLabel,
    },
    ...eventAndEdge(c, rules, c.apiRules.resolutionSource),
    ...settlementAndTrading(c),
    provenance: {
      rawText,
      sourceUrl: `https://polymarket.com/event/${c.eventId}`,
      apiFields: { ...c.apiRules },
      retrievedAt: i.retrievedAt,
      rawHash: createHash("sha256").update(rawText).digest("hex"),
      unrecognized: rules.unrecognized,
    },
  };
  return extractedWithConfirmations(spec, (field) =>
    confirmationFor(i.confirmations, c.venue, c.marketKind, field),
  );
}
