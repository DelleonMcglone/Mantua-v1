/**
 * Task 013 — what a contract's YES pays in each game scenario, as text
 * ("1", "0", "0.5", "void:cost", "unknown", …), and the other payout rules
 * that are compared as published. Equivalence compares these. Pure.
 */

import { fieldAt } from "./field.ts";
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

/** The fields `scenarioPayouts` reads. */
const SCENARIO_FIELDS = [
  "event.overtimeIncluded",
  "edge.tie",
  "edge.postponement",
  "edge.cancellation",
  "edge.abandonment",
] as const;
type ComparedField = (typeof SCENARIO_FIELDS)[number] | (typeof COMPARED_RULES)[number];

const part = (v: unknown, key: string): unknown => (v as Record<string, unknown> | null)?.[key];
const text = (v: unknown): boolean => typeof v === "string" && v.trim() !== "";
/**
 * A payout that says something: a share of $1 between 0 and 1, a void with
 * its refund (cost or mid; "other" does not say how much), or not applicable.
 */
const payoutOk = (p: unknown): boolean => {
  const yes = part(p, "yes");
  switch (part(p, "kind")) {
    case "pays":
      return typeof yes === "number" && yes >= 0 && yes <= 1;
    case "void":
      return part(p, "refund") === "cost" || part(p, "refund") === "mid";
    default:
      return part(p, "kind") === "not_applicable";
  }
};
/** What a usable value is, where it is not words. */
const USABLE: Partial<Record<ComparedField, (v: unknown) => boolean>> = {
  "event.overtimeIncluded": (v) => typeof v === "boolean",
  "edge.tie": payoutOk,
  "edge.postponement": (v) => text(part(v, "deadline")) && payoutOk(part(v, "ifNotPlayed")),
  "edge.cancellation": payoutOk,
  "edge.abandonment": (v) =>
    typeof part(v, "determinedResultStands") === "boolean" && payoutOk(part(v, "otherwise")),
  "settlement.payoutPerContractUsd": (v) => typeof v === "number" && Number.isFinite(v) && v > 0,
};

/**
 * Compared rules recorded as known whose value says nothing: null or blank
 * words, a payout that is not a share of $1, a void without its refund, a
 * contract value that is not a positive number. Two contracts holding the
 * same unusable value do not match on it, so equivalence reads these as
 * unknown. Every field the scenarios read and every one of `COMPARED_RULES`
 * is checked; one without an entry in `USABLE` must hold words, so a rule
 * added later is refused until it does or says what its values are.
 * @param s the spec, as stored: a section or field may be absent (completeness lists those)
 * @returns the field paths
 */
export function unusableRules(s: ContractSpec): PayoutField[] {
  return [...SCENARIO_FIELDS, ...COMPARED_RULES].filter((path) => {
    const f = fieldAt(s, path);
    return f?.status === "known" && !(USABLE[path] ?? text)(f.value);
  });
}
