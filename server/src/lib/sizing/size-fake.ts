/**
 * Task 018 — the hand-computed fixture of the sizing tests: one
 * opportunity at 0.50 (optionally rising with size), payout probability
 * 0.60 central, 0.56 at the 25th percentile and 0.54 at the 10th, on
 * $10,000 of capital; and settings with every limit wide open, so a test
 * tightens exactly the limit it is about.
 */

import type { RiskSettings, SettingsVersion } from "./settings.ts";
import type { Opportunity, Quote } from "./types.ts";

export const T = Date.parse("2026-11-29T12:00:00Z");
export const CAPITAL = 10_000;

/**
 * @param slope how much the net effective price rises per contract
 * @param over quote fields to override at every size
 */
export const quoteAt =
  (slope = 0, over: Partial<Quote> = {}) =>
  (size: number): Quote => {
    const price = 0.5 + slope * size;
    const q = { pCentral: 0.6, p25: 0.56, p10: 0.54, pVoid: 0, notRefunded: 0.01, ...over };
    const low = q.pCentral - 0.05 - price;
    return {
      label: low > 0 ? "positive" : "inconclusive",
      netEv: q.pCentral - price,
      low,
      high: q.pCentral + 0.05 - price,
      price,
      ...q,
      ...(over.label ? { label: over.label } : {}),
    };
  };

export const opp = (over: Partial<Opportunity> = {}): Opportunity => ({
  contractId: "c1",
  side: "yes",
  venue: "polymarket",
  gameId: "g1",
  teamKey: "nfl:BUF",
  asOf: T,
  minOrder: 5,
  maxOrder: null,
  positionLimit: null,
  liquidityLabel: "deep",
  conservativeCapacity: 100_000,
  at: quoteAt(),
  sources: { specVersion: 1 },
  ...over,
});

export const settings = (over: Partial<RiskSettings> = {}): SettingsVersion => ({
  version: 7,
  validFrom: 0,
  setBy: "test",
  reason: "test",
  settings: {
    mode: "sized",
    kellyFraction: 0.25,
    conservativePercentile: 25,
    totalKellyBudget: 1,
    maxPctPerPosition: 1,
    maxPctPerGame: 1,
    maxPctPerTeam: 1,
    maxPctPerDay: 1,
    maxPctPerWeek: 1,
    maxPctNflExposure: 2,
    minNetEvPerDollar: 0.02,
    allowThin: false,
    maxKellyStake: 1,
    ...over,
  },
});
