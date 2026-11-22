/**
 * Task 016 — the hand-computed fixture of the cost tests: a three-level
 * book (bid 0.40 × 5; asks 0.42 × 3 and 0.45 × 7, mid 0.41) and a taker
 * buy of 10 held to settlement under the committed Polymarket schedule.
 */

import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import { fileVersions } from "./schedule.ts";
import type { CostInput } from "./types.ts";

const lv = (rows: [string, string][]) =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);
export const BOOK = makeBook(
  lv([["0.40", "5"]]),
  lv([
    ["0.42", "3"],
    ["0.45", "7"],
  ]),
);
const AS_OF = Date.parse("2026-11-22T12:00:00Z");
export const input = (over: Partial<CostInput> = {}): CostInput => ({
  venue: "polymarket",
  contractId: "c1",
  side: "buy",
  orderType: "taker",
  path: "hold_to_settlement",
  size: 10,
  asOf: AS_OF,
  book: BOOK,
  versions: fileVersions("polymarket"),
  feeType: "sports_fees_v3",
  priceRisk: { sd: 0.01, pairs: 100, mean: 0.002, bucket: "medium" },
  ...over,
});
