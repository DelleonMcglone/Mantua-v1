/**
 * Task 013 — what a contract's YES pays in each game scenario, as text
 * ("1", "0", "0.5", "void:cost", "unknown", …), and the other payout rules
 * that are compared as published. Equivalence compares these. Pure.
 */

import type { ContractSpec, Field, Payout, PayoutField } from "./model.ts";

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
  "settlement.noOutcomeHandling",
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
    "settlement.noOutcomeHandling": s.settlement.noOutcomeHandling,
  };
  return Object.fromEntries(
    COMPARED_RULES.map((k) => [k, of(fields[k], (v) => JSON.stringify(v))]),
  );
}

/** A payout that says something: a share of $1 between 0 and 1, a void, or not applicable. */
const payoutOk = (p: unknown): boolean => {
  const x = (p ?? {}) as { kind?: unknown; yes?: unknown };
  return x.kind === "pays"
    ? typeof x.yes === "number" && x.yes >= 0 && x.yes <= 1
    : x.kind === "void" || x.kind === "not_applicable";
};

/**
 * Payout rules recorded as known whose value says nothing: a blank
 * no-outcome rule, a payout that is not a share of $1, a contract value
 * that is not a positive number. Two contracts holding the same unusable
 * value do not match on it, so equivalence reads these as unknown.
 * @param s the spec
 * @returns the field paths, in the order of the spec
 */
export function unusableRules(s: ContractSpec): PayoutField[] {
  const out: PayoutField[] = [];
  // Specs are read back from the store: a field or a value may be absent (completeness lists those).
  const check = (path: PayoutField, f: Field<unknown> | undefined, ok: (v: unknown) => boolean) => {
    if (f?.status === "known" && !ok(f.value)) out.push(path);
  };
  const part = (key: string) => (v: unknown) =>
    payoutOk((v as Record<string, unknown> | null)?.[key]);
  check("edge.tie", s.edge.tie, payoutOk);
  check("edge.postponement", s.edge.postponement, part("ifNotPlayed"));
  check("edge.cancellation", s.edge.cancellation, payoutOk);
  check("edge.abandonment", s.edge.abandonment, part("otherwise"));
  check(
    "settlement.payoutPerContractUsd",
    s.settlement.payoutPerContractUsd,
    (v) => typeof v === "number" && Number.isFinite(v) && v > 0,
  );
  check(
    "settlement.noOutcomeHandling",
    s.settlement.noOutcomeHandling,
    (v) => typeof v === "string" && v.trim() !== "",
  );
  return out;
}
