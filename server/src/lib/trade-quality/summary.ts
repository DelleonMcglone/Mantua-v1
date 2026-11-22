/**
 * Task 020 — the plain-language summary of an assessment. Templated, and
 * built only from the assessment's own fields: every statement is a field
 * of the assessment, quoted or counted. It describes the call and why. It
 * never tells the reader to trade.
 */

import type { Assessment } from "./types.ts";

const when = (t: number): string => new Date(t).toISOString().replace(".000Z", "Z");

/**
 * @param a the assessment, without its summary
 * @returns two to four sentences describing the call and its reasons
 */
export function summarize(a: Omit<Assessment, "summary">): string {
  const failed = a.checklist.filter((i) => i.result === "fail").length;
  const warned = a.checklist.filter((i) => i.result === "warning").length;
  const head = `Call: ${a.call} (rules version ${String(a.rulesVersion)}, assessed ${when(a.asOf)}). Of ${String(a.checklist.length)} checks, ${String(failed)} failed and ${String(warned)} carried a warning.`;
  if (a.call === "Pass") return `${head} Reasons: ${a.reasons.join("; ")}.`;
  if (a.call === "Investigate")
    return `${head} Net EV is positive after costs, but a person needs to look first. To check: ${a.toCheck.join("; ")}.`;
  if (a.call === "Wait" && a.wait)
    return `${head} Net EV is positive after costs, but it is better assessed later. Trigger: ${a.wait.trigger}, at ${when(a.wait.at)}. It becomes actionable if ${a.wait.actionableIf}; it becomes a pass if ${a.wait.passIf}.`;
  if (a.actionable)
    return `${head} Ready for a trade preview at ${String(a.actionable.contracts)} contracts (${String(a.actionable.dollars)} dollars): net EV ${String(a.actionable.netEvPerContract)} per contract after costs, interval ${String(a.actionable.netEvInterval[0])} to ${String(a.actionable.netEvInterval[1])}; robustness ${a.actionable.robustness}. It stops being actionable if ${a.actionable.invalidatedIf.join("; or ")}. The decision is yours.`;
  return head;
}
