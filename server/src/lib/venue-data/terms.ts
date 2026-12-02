/**
 * Task 012 (D-164) — the Terms effective date each venue's rows are taken
 * under (D-139 condition 5). Polymarket's constant lives with the Task 100
 * reading; a new date on polymarket.com/tos means the reading is repeated
 * and the constant moves with it.
 */

import { POLYMARKET_TERMS_EFFECTIVE_DATE } from "../venues/polymarket-match.ts";
import type { VenueId } from "./model.ts";

export const TERMS_EFFECTIVE_DATE: Readonly<Record<VenueId, string>> = {
  polymarket: POLYMARKET_TERMS_EFFECTIVE_DATE,
};
