/**
 * Task 028 — the preview's size and money-at-risk sections (4 and 5 in
 * screen order). Every number is picked from the source snapshot; nothing
 * is computed here. Pure.
 */

import { pick } from "./pick.ts";
import type { SourceSnapshot } from "./sources.ts";
import type { Section } from "./types.ts";

const sec = (id: Section["id"], title: string, x: Partial<Section>): Section => ({
  id,
  title,
  numbers: [],
  notes: [],
  warnings: [],
  ...x,
});

/** @param s the source snapshot */
export function sizeSection(s: SourceSnapshot): Section {
  const z = s.size;
  const differs = z.chosen !== z.recommended;
  return sec("size", "Size", {
    numbers: [
      pick(s, "size.chosen", "chosen_size", "Your size", "contracts", "Task 028 input"),
      pick(s, "size.recommended", "recommended_size", "Recommended size", "contracts", "Task 018"),
      pick(
        s,
        "atSize.overRecommendation",
        "size_difference",
        "Your size less the recommendation",
        "contracts",
        "Task 018",
      ),
      pick(
        s,
        "size.conservativeCapacity",
        "capacity",
        "Conservative capacity",
        "contracts",
        "Task 017",
      ),
      pick(s, "size.minOrder", "min_order", "Venue minimum order", "contracts", "Task 013"),
    ],
    notes: [
      `The recommendation was set by: ${z.bindingLimit} (Task 018).`,
      ...(z.recommendedReason ? [z.recommendedReason] : []),
    ],
    warnings: differs
      ? ["Your size differs from the recommendation: see what set the recommendation above."]
      : [],
  });
}

/** @param s the source snapshot */
export function moneySection(s: SourceSnapshot): Section {
  return sec("money", "Money at risk", {
    numbers: [
      pick(
        s,
        "atSize.totalCostUsd",
        "total_cost",
        "Total cost",
        "usd",
        "Task 018",
        "average fill, fees and other costs",
      ),
      pick(
        s,
        "atSize.maxLossUsd",
        "max_loss",
        "Maximum loss",
        "usd",
        "Task 018",
        "the whole cost: the contract can settle at zero",
      ),
      pick(s, "atSize.maxPayoutUsd", "max_payout", "Maximum payout", "usd", "Task 018"),
    ],
    warnings: s.atSize ? [] : ["This size cannot be evaluated or does not fill (Tasks 014–018)."],
  });
}
