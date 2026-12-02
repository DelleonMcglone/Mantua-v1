/**
 * Task 014 — test-only inputs for `evaluate`: a spec-complete fixture
 * contract (D-166 confirmations), a hand-computed book and a consensus.
 * Never imported by production code.
 */

import { OWNER_SPEC_CONFIRMATIONS } from "../contract-spec/confirmations.ts";
import { input, RETRIEVED } from "../contract-spec/extract-fake.ts";
import { extractPolymarketSpec } from "../contract-spec/polymarket-extract.ts";
import type { EvInputs } from "./evaluate.ts";

export const K = Date.parse("2026-11-22T18:00:00Z");
export const AS_OF = K - 2 * 3_600_000;

/** Bills (home) YES contract, consensus P(home | decided) 0.6 → payout 0.5997. */
export function inputs(over: Partial<EvInputs> = {}): EvInputs {
  const spec = extractPolymarketSpec(
    input("moneyline", "Bills", { confirmations: OWNER_SPEC_CONFIRMATIONS }),
  );
  return {
    contractId: spec.identity.contractId,
    side: "yes",
    size: 5,
    asOf: AS_OF,
    spec: {
      contractId: spec.identity.contractId,
      version: 3,
      validFrom: RETRIEVED,
      rawHash: "h",
      spec,
      complete: true,
      missing: [],
      diff: null,
      reviewStatus: "initial",
    },
    book: {
      bids: [["0.40", "5"]],
      asks: [
        ["0.42", "3"],
        ["0.45", "7"],
      ],
      receivedAt: AS_OF - 30_000,
      venueTs: AS_OF - 31_000,
      stale: false,
      staleReasons: [],
    },
    status: "open",
    game: { gameId: "2026_12_MIA_BUF", kickoffMs: K, seasonType: "REG" },
    probability: {
      source: "consensus",
      pHome: 0.6,
      asOf: AS_OF - 600_000,
      books: 9,
      bookProbs: [0.57, 0.58, 0.59, 0.6, 0.6, 0.6, 0.61, 0.62, 0.63],
    },
    costs: null,
    priceRisk: null,
    ...over,
  };
}

/**
 * Evenly spaced P(home) samples from lo to hi, standing in for a signal's
 * Task 008 weight refits.
 */
export const samplesBetween = (lo: number, hi: number, n = 201): number[] =>
  Array.from({ length: n }, (_, k) => lo + ((hi - lo) * k) / (n - 1));
