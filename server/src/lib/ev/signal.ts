/**
 * Task 014 — which probability EV may use: an approved signal from the
 * Task 011 eligibility list (`docs/benchmarks/gate-011-2026-11-21/
 * eligibility.json`, D-163) for this decision time and segment, otherwise
 * the market consensus, reported as "no approved signal". The consensus is
 * the baseline every signal is judged against, never an approved signal
 * itself. A list that cannot be read fails closed: no approved signal.
 */

import { readFileSync } from "node:fs";

export type Decision = "early" | "kickoff − 24 h" | "kickoff − 1 h" | "in play";

export interface EligibilityEntry {
  signal: string;
  decision: string;
  status: string;
  segments: string[];
  version?: string;
}
export type Eligibility = readonly EligibilityEntry[];

export const ELIGIBILITY_URL = new URL(
  "../../../../docs/benchmarks/gate-011-2026-11-21/eligibility.json",
  import.meta.url,
);
const BASELINE = "market consensus";

/**
 * The eligibility list's decision time for an as_of.
 * @param asOf unix ms
 * @param kickoffMs the canonical kickoff
 */
export function decisionOf(asOf: number, kickoffMs: number): Decision {
  const h = (kickoffMs - asOf) / 3_600_000;
  if (h <= 0) return "in play";
  if (h <= 1) return "kickoff − 1 h";
  if (h <= 24) return "kickoff − 24 h";
  return "early";
}

/**
 * The committed eligibility list; an empty list when it cannot be read.
 * @param url where the list is (injectable for tests)
 */
export function readEligibility(url: URL = ELIGIBILITY_URL): Eligibility {
  try {
    const doc = JSON.parse(readFileSync(url, "utf8")) as { signals?: EligibilityEntry[] };
    return Array.isArray(doc.signals) ? doc.signals : [];
  } catch {
    return [];
  }
}

/**
 * The approved model signal covering this decision and segment, or null.
 * @param list the eligibility list
 * @param decision the decision time
 * @param segment the game's segment
 */
export function approvedSignal(
  list: Eligibility,
  decision: Decision,
  segment: string,
): EligibilityEntry | null {
  return (
    list.find(
      (e) =>
        e.status === "approved" &&
        e.signal !== BASELINE &&
        (e.decision === decision || e.decision === "every decision time") &&
        (e.segments.includes("all") || e.segments.includes(segment)),
    ) ?? null
  );
}
