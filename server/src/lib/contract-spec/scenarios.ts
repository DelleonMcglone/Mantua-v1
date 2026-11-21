/**
 * Task 013 — what a contract's YES pays in each game scenario, as text
 * ("1", "0", "0.5", "void:cost", "unknown", …), and the other payout rules
 * that are compared as published. Equivalence compares these. Pure.
 */

import type { ContractSpec, Field, Payout } from "./model.ts";

const show = (p: Payout): string =>
  p.kind === "pays" ? String(p.yes) : p.kind === "void" ? `void:${p.refund}` : "n/a";
const of = <T>(f: Field<T>, read: (v: T) => string): string =>
  f.status === "known" ? read(f.value) : "unknown";

/**
 * The payout of YES in each scenario.
 * @param s the spec
 */
export function scenarioPayouts(s: ContractSpec): Record<string, string> {
  const tie = of(s.edge.tie, show);
  const subject = s.identity.marketKind === "moneyline" ? "team" : "YES outcome";
  return {
    [`${subject} wins in regulation`]: "1",
    [`${subject} wins in overtime`]: of(s.event.overtimeIncluded, (ot) => (ot ? "1" : tie)),
    [`${subject} loses`]: "0",
    tie,
    "not played by the deadline": of(
      s.edge.postponement,
      (p) => `${show(p.ifNotPlayed)} after ${p.deadline}`,
    ),
    cancelled: of(s.edge.cancellation, show),
    "abandoned without a result": of(
      s.edge.abandonment,
      (a) =>
        `${show(a.otherwise)}${a.determinedResultStands ? ", a determined result stands" : ""}`,
    ),
  };
}

/** Payout rules compared as published, beyond the scenarios. */
export const COMPARED_RULES = [
  "event.resultSource",
  "edge.venueChange",
  "edge.forfeit",
  "edge.scoreCorrection",
  "settlement.mechanism",
  "settlement.payoutPerContractUsd",
] as const;

/**
 * @param s the spec
 * @returns each compared rule's published value, or "unknown"
 */
export function comparedRules(s: ContractSpec): Record<string, string> {
  const fields: Record<(typeof COMPARED_RULES)[number], Field<unknown>> = {
    "event.resultSource": s.event.resultSource,
    "edge.venueChange": s.edge.venueChange,
    "edge.forfeit": s.edge.forfeit,
    "edge.scoreCorrection": s.edge.scoreCorrection,
    "settlement.mechanism": s.settlement.mechanism,
    "settlement.payoutPerContractUsd": s.settlement.payoutPerContractUsd,
  };
  return Object.fromEntries(
    COMPARED_RULES.map((k) => [k, of(fields[k], (v) => JSON.stringify(v))]),
  );
}
