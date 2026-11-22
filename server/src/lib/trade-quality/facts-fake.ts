/**
 * Task 020 — the fixture of the trade quality tests: an opportunity on
 * which every check passes (an approved signal with evidence, a complete
 * spec, fresh data, a deep book, positive net EV after costs, a size, a
 * robust result, nothing pending), 30 hours before kickoff. A test changes
 * exactly the fact it is about.
 */

import type { RulesVersion } from "./rules.ts";
import type { Facts } from "./types.ts";

export const KICKOFF = Date.parse("2026-11-29T18:00:00Z");
export const AS_OF = KICKOFF - 30 * 3_600_000;
export const INACTIVES = KICKOFF - 90 * 60_000;

export const facts = (over: Partial<Facts> = {}): Facts => ({
  contractId: "c1",
  side: "yes",
  gameId: "2026_13_MIA_BUF",
  venue: "polymarket",
  asOf: AS_OF,
  kickoffMs: KICKOFF,
  signal: { approved: true, source: "synthesis@v9", evidence: true },
  spec: { present: true, complete: true, missing: [], unreviewedChange: false, version: 3 },
  data: { stale: false, staleReasons: [], qualityFlags: [] },
  liquidity: {
    label: "deep",
    reasons: [],
    executableAtSize: true,
    depthNow: 5000,
    depthUsuallyLater: null,
    bestWindow: null,
  },
  ev: {
    label: "positive",
    netEvPerContract: 0.04,
    interval: [0.015, 0.065],
    perDollar: 0.08,
    minPerDollar: 0.02,
    notEvaluable: null,
    afterCosts: true,
  },
  size: {
    contracts: 400,
    dollars: 200,
    reason: null,
    bindingLimit: "sized by fractional Kelly (0.25 of Kelly at the 25th-percentile probability)",
    minOrder: 5,
  },
  robustness: {
    label: "robust",
    why: "net EV stays positive under all 6 standard information, price and cost scenarios",
    flips: [],
    waitNote: null,
    breakEvenPriceMoveCents: 3.5,
  },
  disagreement: {
    category: "valuation difference",
    note: "the model values the home quarterback higher",
  },
  pending: [],
  gap: { payoutProbability: 0.56, marketMid: 0.5 },
  price: { average: 0.5, effective: 0.512 },
  sources: { specVersion: 3, settingsVersion: 2, costModel: "costs-016/1" },
  ...over,
});

export const rules = (over: Partial<RulesVersion["thresholds"]> = {}): RulesVersion => ({
  version: 4,
  validFrom: 0,
  setBy: "test",
  reason: "test",
  thresholds: {
    maxGapToMarket: 0.1,
    betterLiquidityLaterRatio: 2,
    investigateDisagreements: ["information timing", "unexplained"],
    nonBlockingWarnings: ["robustness", "pending_information", "disagreement", "portfolio_fit"],
    ...over,
  },
});
