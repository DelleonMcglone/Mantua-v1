/**
 * Task 012 (D-164) — wording templates the owner has approved for automatic
 * mapping.
 *
 * The brief: never auto-map a contract that is not a plain "team X wins
 * this game"; unclear wording goes to the review queue. Every Polymarket
 * game contract carries overtime, tie and no-result clauses, so none is
 * plain. A contract maps automatically only when its exact wording template
 * (`parseWording(...).templateId`: team names, dates, times and numbers
 * removed, every sentence recognized) is listed here with the owner's
 * approval. A new clause, a reworded sentence or a different market kind is
 * a new template id and goes back to review.
 *
 * Entries are added only on the owner's recorded approval of the template
 * text shown in the review queue — never by the agent on its own judgement.
 */

import type { MarketKind, VenueId } from "./model.ts";

export interface ApprovedTemplate {
  venue: VenueId;
  marketKind: MarketKind;
  /** `parseWording(...).templateId`, 16 hex characters. */
  templateId: string;
  /** The date of the owner's approval, YYYY-MM-DD. */
  approvedOn: string;
  /** Where the approval is recorded (a decision id). */
  decision: string;
}

/**
 * Owner-approved templates. D-165 (2026-11-21): the four Polymarket NFL
 * templates in the first review queue, approved by the owner ("All four").
 */
export const APPROVED_WORDING_TEMPLATES: readonly ApprovedTemplate[] = [
  // Moneyline: overtime included; a tie resolves 50-50; no result by the deadline resolves 50-50.
  {
    venue: "polymarket",
    marketKind: "moneyline",
    templateId: "ad30f07a78d1a64b",
    approvedOn: "2026-11-21",
    decision: "D-165",
  },
  // Total: over N or more combined points; silent on overtime (flagged overtime_unstated); no result 50-50.
  {
    venue: "polymarket",
    marketKind: "total",
    templateId: "807c2add68d20a8c",
    approvedOn: "2026-11-21",
    decision: "D-165",
  },
  // Spread, home team to cover: wins by N or more, otherwise the other team; overtime included; no result 50-50.
  {
    venue: "polymarket",
    marketKind: "spread",
    templateId: "71aa8bd02f3221bf",
    approvedOn: "2026-11-21",
    decision: "D-165",
  },
  // Spread, away team to cover: the same wording with the sides swapped.
  {
    venue: "polymarket",
    marketKind: "spread",
    templateId: "315f89201e9dd404",
    approvedOn: "2026-11-21",
    decision: "D-165",
  },
];

/**
 * The approval covering this template, if any.
 * @param approved the registry (injectable for tests)
 * @param venue the contract's venue
 * @param marketKind the contract's market kind
 * @param templateId the contract's wording template id
 * @returns the approval, or null
 */
export function approvalFor(
  approved: readonly ApprovedTemplate[],
  venue: VenueId,
  marketKind: MarketKind,
  templateId: string,
): ApprovedTemplate | null {
  const key = `${venue}/${marketKind}/${templateId}`;
  return approved.find((a) => `${a.venue}/${a.marketKind}/${a.templateId}` === key) ?? null;
}
