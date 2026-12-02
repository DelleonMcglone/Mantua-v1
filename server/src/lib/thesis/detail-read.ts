/**
 * Task 021 — the detail block of a thesis, read from the same sources as
 * Task 020's assessment: the live EV result (payout interval, main
 * uncertainty driver, costs), the scenario table's rows and skipped
 * scenarios, and the contract's label. Nothing is recomputed: the EV
 * result is Task 014's `evaluate` on the live inputs at the assessed size.
 *
 * Task 009's explanation is not read here. Explanations are produced per
 * game and model offline and no signal is approved (D-163), so no live
 * signal has one; `fromExplanation` converts one when it exists.
 */

import { evaluate } from "../ev/evaluate.ts";
import type { Detailed } from "../trade-quality/assess-read.ts";
import type { Detail, ExplanationPart } from "./types.ts";

/**
 * @param d the detailed assessment (Task 020)
 * @param explanation Task 009's part for the signal's model, when one exists
 */
export function detailOf(d: Detailed, explanation: ExplanationPart | null = null): Detail {
  const i = d.inputs;
  const live = evaluate({ ...i, size: Math.max(d.table.base.evaluatedAtContracts, 1) });
  const pr = i.probability;
  return {
    label: i.spec?.spec.identity.outcomeLabel ?? i.contractId,
    // the approved segments are in Task 011's eligibility list; the probability carries the signal, not its segment
    segment: null,
    payout: live.evaluable
      ? {
          probability: live.payout.probability,
          low: live.payout.low,
          high: live.payout.high,
          driver: live.payout.uncertainty.driver,
          narrowing: live.payout.uncertainty.narrowing.at(0)?.ifResolved ?? null,
        }
      : null,
    hurdlePerContract: live.evaluable && live.costs ? live.costs.totalPerContract : null,
    conservativeCapacity: d.table.base.conservativeCapacity,
    scenarios: d.table.rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      label: r.label,
      netEvPerContract: r.netEvPerContract,
      pnlUsd: r.outcome?.pnlUsd ?? null,
      rule: r.outcome?.rule ?? null,
    })),
    skipped: d.table.skipped.map((s) => ({ id: s.id, reason: s.reason })),
    explanation: pr?.source === "signal" ? explanation : null,
  };
}
