/**
 * Task 025 — the attribution identity. A trade's realized P&L (Task 023)
 * is split into parts that sum to it exactly, with no residual:
 *
 *   realized = expected edge + timing + luck + execution + fees
 *            + settlement + unattributed
 *
 *   expected edge   net EV per contract at the decision (Tasks 014 and
 *                   016) × the quantity closed. For a trade that followed
 *                   a Wait: the EV at the original decision.
 *   timing          after a Wait: (EV at the trigger − EV at the original
 *                   decision) × quantity
 *   execution       the predicted execution cost (average price − mid)
 *                   less the actual one: positive when the fill was better
 *   fees            the predicted fees and other costs (effective −
 *                   average price) less the actual fees
 *   luck            the trading result less what was expected of it: zero
 *                   on average when EV is unbiased
 *   settlement      what luck would be, for a tie or a void (Task 013)
 *   unattributed    a trade with no linked call (opened outside Mantua):
 *                   its whole trading result; its fees are still fees
 *
 * Currency effects stay in Task 023's dollar view, apart from this sum.
 * Exact micro-units; nothing is recalculated. Pure.
 */

import { micro, mul, ZERO, type Micro } from "../pnl/dec.ts";
import type { Trade } from "./types.ts";

export const PART_NAMES = [
  "expectedEdge",
  "timing",
  "luck",
  "execution",
  "fees",
  "settlement",
  "unattributed",
] as const;
export type PartName = (typeof PART_NAMES)[number];
export type Attribution = Record<PartName, Micro> & { realized: Micro; basis: string };

const perContract = (x: number | null): Micro | null => (x === null ? null : micro(x));

/** A tie pays a part; a void refunds. Either way the outcome is the contract's rules, not luck. */
export const isTieOrVoid = (t: Trade): boolean =>
  t.kind === "void" ||
  (t.kind === "settlement" && t.proceeds !== ZERO && t.proceeds !== t.quantity);

/** @param t one trade @returns its parts, which sum to its realized P&L exactly */
export function attribute(t: Trade): Attribution {
  const q = t.quantity;
  const p = t.parts;
  const e = t.entry;
  const ev = perContract(e?.netEvPerContract ?? null);
  const avg = perContract(e?.averagePrice ?? null);
  const eff = perContract(e?.effectivePrice ?? null);
  const mid = perContract(e?.mid ?? null);
  const zero = {
    expectedEdge: ZERO,
    timing: ZERO,
    luck: ZERO,
    execution: ZERO,
    fees: ZERO,
    settlement: ZERO,
    unattributed: ZERO,
  };
  if (!e || ev === null || avg === null || eff === null || mid === null)
    return {
      ...zero,
      unattributed: p.trading,
      fees: -p.fees,
      execution: -p.execution,
      realized: p.total,
      basis: "no linked call with EV and prices: unattributed",
    };
  const expectedNow = mul(ev, q);
  const original =
    e.kind === "reassessment" && t.wait?.netEvPerContract != null
      ? mul(micro(t.wait.netEvPerContract), q)
      : expectedNow;
  const predExecution = mul(avg - mid, q);
  const predFees = mul(eff - avg, q);
  const outcome = p.trading - expectedNow - predFees - predExecution;
  const tie = isTieOrVoid(t);
  return {
    ...zero,
    expectedEdge: original,
    timing: expectedNow - original,
    execution: predExecution - p.execution,
    fees: predFees - p.fees,
    luck: tie ? ZERO : outcome,
    settlement: tie ? outcome : ZERO,
    realized: p.total,
    basis: `call ${String(e.callId)}`,
  };
}

/** Whether the parts sum to realized exactly. */
export const sums = (a: Attribution): boolean =>
  PART_NAMES.reduce((s, k) => s + a[k], ZERO) === a.realized;

/** Several trades' parts added, which still sum to their realized total. */
export function total(xs: readonly Attribution[]): Attribution {
  const out = {
    expectedEdge: ZERO,
    timing: ZERO,
    luck: ZERO,
    execution: ZERO,
    fees: ZERO,
    settlement: ZERO,
    unattributed: ZERO,
    realized: ZERO,
    basis: `${String(xs.length)} trades`,
  };
  for (const a of xs) {
    for (const k of PART_NAMES) out[k] += a[k];
    out.realized += a.realized;
  }
  return out;
}
