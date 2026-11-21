/**
 * Task 011 — the Stage 2 signal eligibility list, under the rules
 * pre-registered in docs/tasks/011-stage-1-gate.md. Per signal and
 * decision time: approved only for a vault "adds information beyond
 * market" verdict with clean integrity and a powered, consistent
 * prospective record; interim when that record is underpowered, or for a
 * vault verdict of "insufficient data"; not approved otherwise. Market
 * consensus is always approved (the baseline); a market-only synthesis is
 * listed as what it is. Pure.
 */

export const ELIGIBILITY_SCHEMA = "stage2-signal-eligibility/1";

export interface SignalEvidence {
  signal: string;
  version: string;
  kind: string;
  decision: string;
  vaultVerdict: string | null;
  /** "clean", or "excluded: <why>". */
  integrity: string;
  prospective: { powered: boolean; consistent: boolean } | null;
  evidence: string;
  segments: string[];
}

export type Status = "approved" | "interim" | "not approved";

export interface Signal extends Omit<SignalEvidence, "prospective"> {
  status: Status;
  reason: string;
}

function judge(e: SignalEvidence): { status: Status; reason: string } {
  if (e.kind.startsWith("synthesis (market only)"))
    return {
      status: "not approved",
      reason: "equals the market consensus: no model passed the Task 008 gate",
    };
  if (e.integrity !== "clean")
    return { status: "not approved", reason: `integrity: ${e.integrity}` };
  if (e.vaultVerdict === null)
    return {
      status: "not approved",
      reason:
        "no vault verdict: the pre-registered table has no row for this case; listed not approved for the owner to decide",
    };
  if (e.vaultVerdict === "insufficient data")
    return { status: "interim", reason: "the vault had too few games with this signal's inputs" };
  if (e.vaultVerdict !== "adds information beyond market")
    return { status: "not approved", reason: `vault verdict: ${e.vaultVerdict}` };
  if (!e.prospective || !e.prospective.powered)
    return { status: "interim", reason: "vault positive; the prospective record is underpowered" };
  if (!e.prospective.consistent)
    return {
      status: "not approved",
      reason: "the powered prospective record contradicts the vault",
    };
  return {
    status: "approved",
    reason: "vault positive, integrity clean, prospective record powered and consistent",
  };
}

export function eligibility(evidence: readonly SignalEvidence[]) {
  const signals: Signal[] = evidence.map(({ prospective: _p, ...e }) => ({
    ...e,
    ...judge({ prospective: _p, ...e }),
  }));
  const approvedModels = signals.filter((s) => s.status === "approved").length;
  signals.push({
    signal: "market consensus",
    version: "task-001:median:proportional",
    kind: "market",
    decision: "every decision time",
    vaultVerdict: null,
    integrity: "clean",
    evidence: "docs/tasks/001-historical-odds-consensus-feed.md",
    segments: ["all"],
    status: "approved",
    reason: "the baseline every signal is judged against",
  });
  return {
    schema: ELIGIBILITY_SCHEMA,
    approvedModels,
    stage2: approvedModels
      ? "Stage 2 may use the approved signals in their listed segments and decision times only."
      : "No model signal is approved: Stage 2 (EV, trade quality, position sizing) uses the market consensus; models appear only as research context.",
    signals,
  };
}
