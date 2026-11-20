/**
 * Task 008 — the inclusion gate. A candidate may carry weight at a
 * decision time only if the Task 007 report's verdict for it at that same
 * decision time is "adds information beyond market". Every other
 * candidate is excluded, with its verdict (or the absence of one) and the
 * report id as the recorded reason. Pure.
 */

import type { Gate, Exclusion } from "./types.ts";

export const ADDS_INFORMATION = "adds information beyond market";

/** The part of a Task 007 evidence line the gate reads. */
export interface VerdictLine {
  model: string;
  mode: string;
  adjusted: { verdict: string };
}

/**
 * @param lines the Task 007 report's verdict lines
 * @param candidates every model that could be weighted
 * @param decision the decision-time label ("kickoff − 1 h")
 * @param reportId the report the lines came from
 * @returns the eligible models and every exclusion with its reason
 */
export function inclusionGate(
  lines: readonly VerdictLine[],
  candidates: readonly string[],
  decision: string,
  reportId: string,
): Gate {
  const eligible: string[] = [];
  const excluded: Exclusion[] = [];
  for (const model of candidates) {
    const line = lines.find((l) => l.model === model && l.mode === decision);
    if (line?.adjusted.verdict === ADDS_INFORMATION) eligible.push(model);
    else
      excluded.push({
        model,
        reason: line
          ? `007 verdict at ${decision}: "${line.adjusted.verdict}" (${reportId})`
          : `no Task 007 verdict at ${decision} (${reportId})`,
      });
  }
  return { reportId, decision, eligible, excluded };
}
