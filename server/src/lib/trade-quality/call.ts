/**
 * Task 020 — one call per opportunity, by rules applied in this order:
 *
 *  1. PASS if any blocking item fails: reliability (no approved signal, or
 *     the evidence flag is false), executable price (not tradeable), net
 *     EV (not positive after costs) or size (none at the minimum order).
 *     Every failed item is given as a reason, not only the first.
 *  2. INVESTIGATE if net EV is positive but something needs a human look:
 *     an unreviewed spec change, a data-quality flag, a disagreement the
 *     rules name, a gap to the market beyond the threshold, a trade that
 *     a likely scenario flips for a reason no scheduled information will
 *     settle, or one that would breach an exposure limit or the weekly
 *     risk budget (Task 024). It lists exactly what to check.
 *  3. WAIT if net EV is positive but scheduled information due before
 *     kickoff would flip the decision, or liquidity is usually much deeper
 *     later. It gives the trigger and what would follow.
 *  4. ACTIONABLE only if nothing above applies and every remaining warning
 *     is one the rules list as non-blocking. It gives the size and the
 *     conditions under which it stops being actionable.
 *
 * A blocking failure always produces Pass. Thresholds come from the rules
 * version. Nothing is computed here but the comparison of facts to rules.
 */

import { checklist } from "./checklist.ts";
import { actionableOf, flippingInfo, waitOf } from "./outcomes.ts";
import type { RulesVersion } from "./rules.ts";
import { summarize } from "./summary.ts";
import {
  NOTE,
  type Assessment,
  type Call,
  type ChecklistItem,
  type Facts,
  type ItemId,
} from "./types.ts";

const BLOCKING: readonly ItemId[] = ["reliability", "executable_price", "net_ev", "size"];
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const iso = (t: number): string => new Date(t).toISOString();

/**
 * @param f the facts at as_of (Tasks 008–019)
 * @param rules the rules version in force at as_of
 */
export function assess(f: Facts, rules: RulesVersion): Assessment {
  const items = checklist(f, rules);
  const t = rules.thresholds;
  const item = (id: ItemId): ChecklistItem => items.find((i) => i.id === id) ?? items[0];
  const failed = items.filter((i) => i.result === "fail");
  let call: Call;
  const reasons: string[] = [];
  const toCheck: string[] = [];
  let wait: Assessment["wait"] = null;
  let actionable: Assessment["actionable"] = null;
  if (failed.some((i) => BLOCKING.includes(i.id))) {
    call = "Pass";
    reasons.push(...failed.map((i) => i.value));
  } else {
    if (item("contract").result !== "pass")
      toCheck.push(`the contract's rules (${item("contract").value})`);
    if (item("data").result !== "pass") toCheck.push(`the market data (${item("data").value})`);
    if (item("portfolio_fit").result === "fail")
      toCheck.push(`the portfolio fit (${item("portfolio_fit").value})`);
    if (item("disagreement").result === "warning")
      toCheck.push(`why Mantua and the market disagree (${item("disagreement").value})`);
    const gap =
      f.gap.payoutProbability !== null && f.gap.marketMid !== null
        ? Math.abs(f.gap.payoutProbability - f.gap.marketMid)
        : 0;
    if (gap > t.maxGapToMarket)
      toCheck.push(
        `the gap to the market: ${(gap * 100).toFixed(1)} points, above the ${(t.maxGapToMarket * 100).toFixed(0)}-point threshold`,
      );
    const info = flippingInfo(f);
    for (const r of f.research?.unreflected ?? [])
      toCheck.push(`important news not yet in Mantua's inputs: ${r.claim} (finding ${r.key})`);
    if (f.robustness.label === "fragile" && !info)
      toCheck.push(`the trade's robustness (${f.robustness.why})`);
    const otherWarnings = items.filter(
      (i) => i.result === "warning" && !t.nonBlockingWarnings.includes(i.id),
    );
    if (toCheck.length > 0) call = "Investigate";
    else if ((wait = waitOf(f, t)) !== null) call = "Wait";
    else if (otherWarnings.length > 0) {
      call = "Investigate";
      toCheck.push(...otherWarnings.map((i) => i.value));
    } else {
      call = "Actionable";
      actionable = actionableOf(f);
    }
  }
  const low = f.ev.interval?.[0] ?? null;
  const base = {
    contractId: f.contractId,
    side: f.side,
    gameId: f.gameId,
    venue: f.venue,
    asOf: f.asOf,
    kickoffMs: f.kickoffMs,
    call,
    rulesVersion: rules.version,
    checklist: items,
    reasons,
    toCheck,
    wait,
    actionable,
    rankKey: low !== null && f.price.average ? r4(low / f.price.average) : null,
    sources: { ...f.sources, rulesVersion: rules.version, assessedAt: iso(f.asOf) },
    note: NOTE,
  };
  return { ...base, summary: summarize(base) };
}
