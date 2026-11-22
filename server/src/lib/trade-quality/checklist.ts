/**
 * Task 020 — the ten-item checklist for one opportunity. Each item reads
 * what an earlier task already established and returns pass, fail or
 * warning with a plain value and its source. Nothing is computed here.
 *
 *  1 reliability   approved signal in use (011) and evidence flag true (008)
 *  2 contract      spec complete, no unreviewed rule change (013)
 *  3 data          not stale, no data-quality flag (012)
 *  4 executable    liquidity deep or adequate (017), fills at the size
 *  5 net EV        "positive" after costs, interval above zero (014–016),
 *                  and per dollar above the owner's minimum
 *  6 size          a size at or above the minimum order (018)
 *  7 robustness    the 019 label, and what flips it
 *  8 disagreement  the 009 classification
 *  9 pending       information due before kickoff (015, 019)
 * 10 portfolio     within exposure and concentration limits (018)
 */

import type { RulesVersion } from "./rules.ts";
import type { ChecklistItem, Facts, ItemId, ItemResult } from "./types.ts";

const pts = (x: number | null): string =>
  x === null ? "unknown" : `${(x * 100).toFixed(1)} points`;

/**
 * @param f the facts at as_of
 * @param rules the rules version in force
 * @returns the ten items, in order
 */
export function checklist(f: Facts, rules: RulesVersion): ChecklistItem[] {
  const t = rules.thresholds;
  const out: ChecklistItem[] = [];
  const add = (id: ItemId, result: ItemResult, value: string, source: string) =>
    out.push({ n: out.length + 1, id, result, value, source });
  add(
    "reliability",
    f.signal.approved && f.signal.evidence ? "pass" : "fail",
    !f.signal.approved
      ? `no approved signal: the probability is ${f.signal.source}`
      : f.signal.evidence
        ? `approved signal ${f.signal.source}, evidence flag true`
        : `approved signal ${f.signal.source}, but the evidence flag is false`,
    "Tasks 011 and 008",
  );
  add(
    "contract",
    !f.spec.present || !f.spec.complete ? "fail" : f.spec.unreviewedChange ? "warning" : "pass",
    !f.spec.present
      ? "no contract spec in force"
      : !f.spec.complete
        ? `spec incomplete: ${f.spec.missing.join(", ")}`
        : f.spec.unreviewedChange
          ? `spec version ${String(f.spec.version)} has a rule change not yet reviewed`
          : `spec version ${String(f.spec.version)} complete`,
    "Task 013",
  );
  add(
    "data",
    f.data.stale ? "fail" : f.data.qualityFlags.length > 0 ? "warning" : "pass",
    f.data.stale
      ? `stale data: ${f.data.staleReasons.join(", ")}`
      : f.data.qualityFlags.length > 0
        ? `data-quality flags: ${f.data.qualityFlags.join(", ")}`
        : "live data fresh, no quality flag",
    "Task 012",
  );
  const tradeable = f.liquidity.label === "deep" || f.liquidity.label === "adequate";
  add(
    "executable_price",
    tradeable && f.liquidity.executableAtSize ? "pass" : "fail",
    !tradeable
      ? `liquidity is ${f.liquidity.label}${f.liquidity.reasons.length ? ` (${f.liquidity.reasons.join("; ")})` : ""}`
      : f.liquidity.executableAtSize
        ? `liquidity ${f.liquidity.label}; the price is executable at the proposed size`
        : "the proposed size does not fill completely at the quoted prices",
    "Tasks 017 and 012",
  );
  const positive =
    f.ev.label === "positive" && f.ev.interval !== null && f.ev.interval[0] > 0 && f.ev.afterCosts;
  const enough = f.ev.perDollar !== null && f.ev.perDollar >= f.ev.minPerDollar;
  add(
    "net_ev",
    positive && enough ? "pass" : "fail",
    f.ev.notEvaluable
      ? `not evaluable: ${f.ev.notEvaluable}`
      : !f.ev.afterCosts
        ? "net EV after costs is not available"
        : !positive
          ? `net EV label is "${f.ev.label}"${f.ev.interval ? `, interval ${pts(f.ev.interval[0])} to ${pts(f.ev.interval[1])}` : ""}`
          : enough
            ? `positive after costs: ${pts(f.ev.netEvPerContract)} per contract, interval ${pts(f.ev.interval?.[0] ?? null)} to ${pts(f.ev.interval?.[1] ?? null)}`
            : `net EV per dollar ${String(f.ev.perDollar)} is under the minimum of ${String(f.ev.minPerDollar)}`,
    "Tasks 014, 015 and 016",
  );
  add(
    "size",
    f.size.contracts >= f.size.minOrder && f.size.contracts > 0 ? "pass" : "fail",
    f.size.contracts > 0
      ? `${String(f.size.contracts)} contracts (${f.size.bindingLimit})`
      : `no size: ${f.size.reason ?? "zero"}`,
    "Task 018",
  );
  const flip = f.robustness.flips.at(0);
  add(
    "robustness",
    f.robustness.label === "robust"
      ? "pass"
      : f.robustness.label === "not applicable"
        ? "fail"
        : "warning",
    `${f.robustness.label}: ${f.robustness.why}${flip && f.robustness.label !== "robust" ? ` (first flip: ${flip.scenario})` : ""}`,
    "Task 019",
  );
  add(
    "disagreement",
    f.disagreement && t.investigateDisagreements.includes(f.disagreement.category)
      ? "warning"
      : "pass",
    f.disagreement
      ? `${f.disagreement.category}: ${f.disagreement.note}`
      : "no model disagreement to classify",
    "Task 009",
  );
  const flipping = f.pending.filter((p) => p.wouldFlip);
  add(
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
  );
  const capped =
    /^limited by maximum (per game|per team|per day|per week|NFL exposure)|^limited by available capital/.test(
      f.size.bindingLimit,
    );
  add(
    "portfolio_fit",
    f.size.contracts === 0 && /capital/.test(f.size.reason ?? "")
      ? "fail"
      : capped
        ? "warning"
        : "pass",
    capped
      ? `within limits, at one of them: ${f.size.bindingLimit}`
      : "within exposure and concentration limits",
    "Task 018",
  );
  return out;
}
