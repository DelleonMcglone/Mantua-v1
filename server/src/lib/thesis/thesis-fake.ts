/**
 * Task 021 — constructed thesis inputs for tests. Each is Task 020's
 * fixture facts with a few fields changed, assessed by the real call
 * rules, plus a detail block. None is a real opportunity.
 */

import { assess } from "../trade-quality/call.ts";
import { facts, rules } from "../trade-quality/facts-fake.ts";
import type { Facts } from "../trade-quality/types.ts";
import type { Detail, ExplanationPart, ThesisInput } from "./types.ts";

export const explanation = (over: Partial<ExplanationPart> = {}): ExplanationPart => ({
  model: "synthesis@v9",
  gapPoints: 6,
  category: "valuation difference",
  factors: [
    { factor: "quarterback", model: 0.21, market: 0.09, diff: 0.12 },
    { factor: "team strength", model: 0.3, market: 0.24, diff: 0.06 },
    { factor: "home field", model: 0.1, market: 0.07, diff: 0.03 },
    { factor: "rest", model: 0.02, market: 0.01, diff: 0.01 },
  ],
  record: { n: 84, judgement: "no clear difference" },
  marketMove: null,
  ...over,
});

export const detail = (over: Partial<Detail> = {}): Detail => ({
  label: "Bills",
  segment: "all",
  payout: {
    probability: 0.56,
    low: 0.52,
    high: 0.6,
    driver: "how well the model is estimated",
    narrowing: "the starting quarterback is confirmed",
  },
  hurdlePerContract: 0.012,
  conservativeCapacity: 1200,
  scenarios: [
    {
      id: "market-is-right",
      kind: "model",
      label: "negative",
      netEvPerContract: -0.012,
      pnlUsd: null,
      rule: null,
    },
    {
      id: "most-bearish-model",
      kind: "model",
      label: "uncertain",
      netEvPerContract: 0.006,
      pnlUsd: null,
      rule: null,
    },
    {
      id: "contract-tie",
      kind: "contract",
      label: "positive",
      netEvPerContract: 0.04,
      pnlUsd: 0,
      rule: "a tie pays each side half",
    },
    {
      id: "contract-void",
      kind: "contract",
      label: "positive",
      netEvPerContract: 0.04,
      pnlUsd: -4.8,
      rule: "a void refunds the price, not the fees",
    },
  ],
  skipped: [],
  explanation: explanation(),
  ...over,
});

/** @param f changes to the fixture facts @param d changes to the detail */
export function input(f: Partial<Facts> = {}, d: Partial<Detail> = {}): ThesisInput {
  const all = facts(f);
  return { assessment: assess(all, rules()), facts: all, detail: detail(d) };
}
