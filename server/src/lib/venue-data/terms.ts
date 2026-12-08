/**
 * Task 012 (D-164) — the Terms effective date each venue's rows are taken
 * under (D-139 condition 5). Polymarket's constant lives with the Task 100
 * reading; a new date on polymarket.com/tos means the reading is repeated
 * and the constant moves with it. Kalshi's is the last-modified date of its
 * Developer Agreement v1.1 PDF (`docs/venues/kalshi.md`), the terms its API
 * binds on first use; a Kalshi row is only ever written under the written
 * authorization recorded in `docs/venues/kalshi-authorization.json`.
 */

import { POLYMARKET_TERMS_EFFECTIVE_DATE } from "../venues/polymarket-match.ts";
import { KALSHI_TERMS_EFFECTIVE_DATE } from "./kalshi/rest.ts";
import type { VenueId } from "./model.ts";

export const TERMS_EFFECTIVE_DATE: Readonly<Record<VenueId, string>> = {
  polymarket: POLYMARKET_TERMS_EFFECTIVE_DATE,
  kalshi: KALSHI_TERMS_EFFECTIVE_DATE,
};
