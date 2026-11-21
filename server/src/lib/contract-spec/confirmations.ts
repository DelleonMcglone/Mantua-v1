/**
 * Task 013 — spec fields the owner has confirmed for a venue, where neither
 * the venue API nor the rules text settles them (a rule the text is silent
 * on, or a fact only the venue's documentation states). A confirmation is
 * recorded with the owner's decision id and is the only way an unknown
 * payout field becomes known. Entries are added only on the owner's
 * recorded decision, never by the agent.
 */

import type { MarketKind, VenueId } from "../venue-data/model.ts";
import type { FieldPath } from "./model.ts";

export interface SpecConfirmation {
  venue: VenueId;
  field: FieldPath;
  /** The market kinds it covers, or every kind. */
  marketKinds: readonly MarketKind[] | "all";
  value: unknown;
  decision: string;
  approvedOn: string;
}

/** The owner's confirmations. Empty until the owner records one. */
export const OWNER_SPEC_CONFIRMATIONS: readonly SpecConfirmation[] = [];

/**
 * The confirmation covering a field, if any.
 * @param cs the registry (injectable for tests)
 * @param venue the contract's venue
 * @param kind the contract's market kind
 * @param field the field path
 */
export function confirmationFor(
  cs: readonly SpecConfirmation[],
  venue: VenueId,
  kind: MarketKind,
  field: FieldPath,
): SpecConfirmation | null {
  return (
    cs.find(
      (c) =>
        `${c.venue}/${c.field}` === `${venue}/${field}` &&
        (c.marketKinds === "all" || c.marketKinds.includes(kind)),
    ) ?? null
  );
}
