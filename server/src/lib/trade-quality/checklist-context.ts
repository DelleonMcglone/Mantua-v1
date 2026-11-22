/**
 * Task 020 — checklist items 7 to 10, the context around a positive net
 * EV: robustness (019), disagreement (009), pending information (015 and
 * 019) and portfolio fit (018, and Task 024's pre-trade exposure check
 * when one was run). Each reads what the earlier task already
 * established; nothing is computed here.
 */

import type { Thresholds } from "./rules.ts";
import type { Facts, ItemId, ItemResult } from "./types.ts";

type Row = [ItemId, ItemResult, string, string];

/**
 * @param f the facts at as_of
 * @param t the thresholds of the rules version in force
 * @returns items 7 to 10 as [id, result, value, source], in order
 */
export function contextItems(f: Facts, t: Thresholds): Row[] {
  const out: Row[] = [];
  const flip = f.robustness.flips.at(0);
  out.push([
    "robustness",
    f.robustness.label === "robust"
      ? "pass"
      : f.robustness.label === "not applicable"
        ? "fail"
        : "warning",
    `${f.robustness.label}: ${f.robustness.why}${flip && f.robustness.label !== "robust" ? ` (first flip: ${flip.scenario})` : ""}`,
    "Task 019",
  ]);
  out.push([
    "disagreement",
    f.disagreement && t.investigateDisagreements.includes(f.disagreement.category)
      ? "warning"
      : "pass",
    f.disagreement
      ? `${f.disagreement.category}: ${f.disagreement.note}`
      : "no model disagreement to classify",
    "Task 009",
  ]);
  const flipping = f.pending.filter((p) => p.wouldFlip);
  out.push([
    "pending_information",
    flipping.length > 0 ? "warning" : "pass",
    f.pending.length === 0
      ? "nothing due before kickoff would change the decision"
      : f.pending
          .map(
            (p) =>
              `${p.what} at ${new Date(p.at).toISOString()}${p.wouldFlip ? " (would flip the decision)" : ""}`,
          )
          .join("; "),
    "Tasks 015 and 019",
  ]);
  const capped =
    /^limited by maximum (per game|per team|per day|per week|NFL exposure)|^limited by available capital/.test(
      f.size.bindingLimit,
    );
  // Task 024: the trade fails the fit when it would breach a limit or the weekly risk budget; it warns near a limit
  const x = f.exposure;
  const breach = x !== undefined && (x.breaches.length > 0 || x.overBudget);
  const near =
    capped ||
    (x?.warnings.length ?? 0) > 0 ||
    f.size.bindingLimit === "limited by correlated exposure";
  out.push([
    "portfolio_fit",
    breach || (f.size.contracts === 0 && /capital/.test(f.size.reason ?? ""))
      ? "fail"
      : near
        ? "warning"
        : "pass",
    breach
      ? `would breach: ${[...x.breaches, ...(x.overBudget ? ["the weekly risk budget on correlated bad-week loss"] : [])].join("; ")}`
      : capped
        ? `within limits, at one of them: ${f.size.bindingLimit}`
        : x && x.warnings.length > 0
          ? `within limits, past the warning level of: ${x.warnings.join("; ")}`
          : f.size.bindingLimit === "limited by correlated exposure"
            ? "within limits: the size was scaled down by correlated exposure"
            : "within exposure and concentration limits",
    x ? "Tasks 018 and 024" : "Task 018",
  ]);
  return out;
}
