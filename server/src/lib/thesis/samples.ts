/**
 * Task 021 — the twenty constructed inputs of the hand review, across the
 * three call types. None is a real opportunity: production has no
 * approved signal (D-163), so it has no thesis to show. Each is the
 * fixture with a few fields changed and assessed by the real call rules.
 */

import { facts, INACTIVES } from "../trade-quality/facts-fake.ts";
import { explanation, input } from "./thesis-fake.ts";
import type { ThesisInput } from "./types.ts";

const base = facts();
const flipping = [{ what: "inactives (kickoff − 90 min)", at: INACTIVES, wouldFlip: true }];
const quiet = [{ what: "inactives (kickoff − 90 min)", at: INACTIVES, wouldFlip: false }];
const fragile = {
  ...base.robustness,
  label: "fragile" as const,
  why: "a likely scenario flips it: qb-out (the home quarterback is ruled out)",
  flips: [{ scenario: "qb-out", kind: "information" }],
};
const mixed = {
  ...base.robustness,
  label: "mixed" as const,
  why: "net EV is not positive under: price-plus-5c",
  flips: [{ scenario: "price-plus-5c", kind: "price" }],
};
const oneFactor = explanation({
  factors: [{ factor: "quarterback", model: 0.3, market: 0.06, diff: 0.24 }],
});
const thin = explanation({ record: { n: 9, judgement: "too few to judge" } });
const timing = {
  category: "information timing" as const,
  note: "the market moved after the inputs were read",
};

/** Twenty constructed inputs across the three call types, for the hand review. */
export const samples = (): { name: string; input: ThesisInput }[] => [
  { name: "A1 actionable, clean", input: input() },
  { name: "A2 actionable, one factor only", input: input({}, { explanation: oneFactor }) },
  { name: "A3 actionable, thin record", input: input({}, { explanation: thin }) },
  {
    name: "A4 actionable, no record",
    input: input({}, { explanation: explanation({ record: null }) }),
  },
  { name: "A5 actionable, mixed robustness", input: input({ robustness: mixed }) },
  { name: "A6 actionable, information due that does not flip", input: input({ pending: quiet }) },
  {
    name: "A7 actionable, at the per-game limit",
    input: input({
      size: {
        ...base.size,
        contracts: 150,
        dollars: 75,
        bindingLimit: "limited by maximum per game",
      },
    }),
  },
  {
    name: "A8 actionable, no side",
    input: input({ side: "no", price: { average: 0.43, effective: 0.441 } }, { label: "Dolphins" }),
  },
  { name: "A9 actionable, no factor breakdown", input: input({}, { explanation: null }) },
  {
    name: "A10 actionable, scenarios not run",
    input: input(
      {},
      {
        scenarios: [],
        skipped: [
          { id: "market-is-right", reason: "the probability is already the market consensus" },
          { id: "most-bearish-model", reason: "no model is eligible" },
        ],
      },
    ),
  },
  {
    name: "A11 actionable, adequate liquidity",
    input: input(
      { liquidity: { ...base.liquidity, label: "adequate", bestWindow: "1–6 h" } },
      { conservativeCapacity: 180 },
    ),
  },
  {
    name: "A12 actionable, model beat the market on record",
    input: input(
      {},
      { explanation: explanation({ record: { n: 140, judgement: "model beat the market" } }) },
    ),
  },
  {
    name: "W1 wait, inactives would flip it",
    input: input({ pending: flipping, robustness: fragile }),
  },
  {
    name: "W2 wait, liquidity deeper later",
    input: input({
      liquidity: { ...base.liquidity, depthNow: 400, depthUsuallyLater: 1600, bestWindow: "1–6 h" },
    }),
  },
  {
    name: "W3 wait, one factor and inactives",
    input: input({ pending: flipping, robustness: fragile }, { explanation: oneFactor }),
  },
  {
    name: "I1 investigate, information timing",
    input: input(
      { disagreement: timing },
      { explanation: explanation({ category: "information timing", marketMove: -0.14 }) },
    ),
  },
  {
    name: "I2 investigate, unexplained",
    input: input(
      { disagreement: { category: "unexplained", note: "no shared input explains the gap" } },
      { explanation: explanation({ category: "unexplained" }) },
    ),
  },
  {
    name: "I3 investigate, unreviewed rule change",
    input: input({ spec: { ...base.spec, unreviewedChange: true } }),
  },
  {
    name: "I4 investigate, large gap",
    input: input(
      { gap: { payoutProbability: 0.66, marketMid: 0.5 } },
      {
        payout: {
          probability: 0.66,
          low: 0.61,
          high: 0.71,
          driver: "how well the model is estimated",
          narrowing: null,
        },
      },
    ),
  },
  {
    name: "I5 investigate, fragile with nothing scheduled",
    input: input({
      robustness: {
        ...fragile,
        flips: [{ scenario: "price-plus-3c", kind: "price" }],
        why: "a likely scenario flips it: price-plus-3c (the price is 3 cents worse)",
      },
    }),
  },
];
