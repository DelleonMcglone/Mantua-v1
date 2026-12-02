/**
 * Task 013 — test-only inputs for spec extraction: the recorded Gamma
 * fixture's contracts with their Task 012 mappings. Never imported by
 * production code.
 */

import { CONTRACTS, GAMES } from "../venue-data/feed-fake.ts";
import { mapContract } from "../venue-data/mapping.ts";
import type { VenueContract } from "../venue-data/model.ts";
import { APPROVED_WORDING_TEMPLATES } from "../venue-data/templates.ts";
import type { ExtractInput } from "./polymarket-extract.ts";

export const RETRIEVED = Date.parse("2026-11-21T19:30:00Z");

/**
 * One fixture contract as extraction input.
 * @param kind market kind
 * @param label the outcome label of the token
 * @param over overrides
 */
export function input(kind: string, label: string, over: Partial<ExtractInput> = {}): ExtractInput {
  const contract = CONTRACTS.find(
    (c) => c.marketKind === kind && c.outcomeLabel === label,
  ) as VenueContract;
  const m = mapContract(contract, GAMES, APPROVED_WORDING_TEMPLATES);
  return {
    contract,
    canonicalGameId: m.canonicalGameId,
    outcome: m.outcome,
    clarifications: [],
    retrievedAt: RETRIEVED,
    confirmations: [],
    ...over,
  };
}
