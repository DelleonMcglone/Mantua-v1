/**
 * Task 025 — the process grade of a trade, separate from its outcome.
 * Four checks, each pass, fail, or not applicable:
 *
 *   call rules   the trade was opened on an Actionable call (Task 020),
 *                directly or at a Wait's trigger
 *   limits       the size was no larger than Task 018 recommended, and
 *                Task 024's check found no limit the trade would breach
 *   execution    the fill and fees cost no more than Task 016 predicted,
 *                plus the tolerance per contract (versioned setting)
 *   plan         held to settlement, or sold after its Task 021 thesis
 *                was invalidated; a sale with no thesis is not applicable
 *
 * A: every check that applies passes. B: one fails. C: two. D: three or
 * more. A trade with no linked call is "ungraded". A trade can win with a
 * D and lose with an A. Pure.
 */

import { micro, mul, ZERO } from "../pnl/dec.ts";
import type { Attribution } from "./identity.ts";
import type { Trade } from "./types.ts";

export type Check = "pass" | "fail" | "n/a";
export type Grade = "A" | "B" | "C" | "D" | "ungraded";

/**
 * @param t the trade
 * @param a its attribution
 * @param tolerance how much more per contract than predicted still counts as close
 */
export function processGrade(t: Trade, a: Attribution, tolerance: number) {
  const e = t.entry;
  if (!e)
    return {
      grade: "ungraded" as Grade,
      checks: null,
      why: "opened outside Mantua: no call to grade against",
    };
  const over = -(a.execution + a.fees);
  const checks: Record<"callRules" | "limits" | "execution" | "plan", Check> = {
    callRules: e.call === "Actionable" ? "pass" : "fail",
    limits: t.quantity <= micro(e.recommendedContracts) && !e.breachedLimits ? "pass" : "fail",
    execution: over <= mul(micro(tolerance), t.quantity) ? "pass" : "fail",
    plan:
      t.kind !== "close"
        ? "pass"
        : t.thesis === null
          ? "n/a"
          : t.thesis.invalidatedBefore
            ? "pass"
            : "fail",
  };
  const fails = Object.values(checks).filter((c) => c === "fail").length;
  const grade: Grade = fails === 0 ? "A" : fails === 1 ? "B" : fails === 2 ? "C" : "D";
  return {
    grade,
    checks,
    why:
      fails === 0
        ? "met the call rules, the limits, the cost prediction and the plan"
        : Object.entries(checks)
            .filter(([, c]) => c === "fail")
            .map(([k]) => k)
            .join(", "),
    excessCostOverPrediction: over > ZERO ? over : ZERO,
  };
}
