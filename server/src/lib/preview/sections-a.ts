/**
 * Task 028 — the preview's first three sections, in screen order: what
 * you are buying, Mantua's call, and the price. Every number is picked
 * from the source snapshot; nothing is computed here. Pure.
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
export function whatSection(s: SourceSnapshot): Section {
  const c = s.contract;
  return sec("what", "What you're buying", {
    numbers: [
      pick(
        s,
        "contract.payoutPerContractUsd",
        "payout_per_contract",
        "Pays per contract if it wins",
        "usd",
        "Task 013",
      ),
    ],
    notes: [`${c.title}: ${c.outcomeLabel} (buy), on ${c.venue}.`, ...c.summary],
    warnings: [
      ...c.nonStandard.map((r) => `Non-standard rule: ${r}`),
      ...(c.specComplete ? [] : ["The contract spec is not complete (Task 013)."]),
    ],
  });
}

/** @param s the source snapshot */
export function callSection(s: SourceSnapshot): Section {
  const k = s.call;
  return sec("call", `Mantua's call: ${k.call}`, {
    notes: [
      k.summary,
      ...k.reasons.map((r) => `Reason: ${r}`),
      ...k.toCheck.map((r) => `To check: ${r}`),
      ...(k.wait ? [`Waiting for: ${k.wait}`] : []),
      s.thesis
        ? `Thesis ${String(s.thesis.id)} (${s.thesis.state}).`
        : "No thesis recorded for this contract (Task 021).",
    ],
  });
}

/** @param s the source snapshot */
export function priceSection(s: SourceSnapshot): Section {
  const e = s.executable;
  return sec("price", "Price", {
    numbers: [
      pick(
        s,
        "executable.averagePrice",
        "average_fill",
        "Average fill for this size",
        "price",
        "Task 012",
      ),
      pick(
        s,
        "executable.worstPrice",
        "worst_price",
        "Worst price for this size",
        "price",
        "Task 012",
      ),
      pick(s, "executable.mid", "mid", "Mid", "price", "Task 012"),
      pick(
        s,
        "consensus.payoutProbability",
        "consensus",
        "Market consensus (Mantua's payout probability, D-163)",
        "probability",
        "Task 014",
      ),
      pick(
        s,
        "executable.filledContracts",
        "fillable",
        "Contracts the book can fill now",
        "contracts",
        "Task 012",
      ),
    ],
    notes: [`Liquidity: ${e.liquidityLabel} (Task 017).`, ...e.liquidityReasons],
    warnings: [
      ...(e.complete
        ? []
        : [
            `Partial fill: the book holds only ${String(e.filledContracts ?? 0)} contracts at any price for this size.`,
          ]),
      ...(e.stale ? [`Stale data: ${e.staleReasons.join(", ")} (Task 012).`] : []),
    ],
  });
}
