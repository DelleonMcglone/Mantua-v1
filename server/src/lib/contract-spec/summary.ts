/**
 * Task 013 — a contract's plain-language summary, generated only from its
 * spec (templated, nothing else read): what pays, ties, overtime,
 * postponement, cancellation, abandonment, venue moves, forfeits, score
 * corrections, the result source and settlement. Rules that differ from a
 * plain "pays on the outcome, nothing else" come first; unknown fields are
 * shown as unknown, never left out. Pure.
 */

import type { ContractSpec, Field, Payout } from "./model.ts";

type Line = [text: string, nonStandard: boolean];

function pays(p: Payout): string {
  if (p.kind === "void") return `is void (refund at ${p.refund})`;
  if (p.kind === "not_applicable") return "is unaffected";
  if (p.yes === 0.5) return "pays half";
  if (p.yes === 0) return "pays nothing";
  if (p.yes === 1) return "pays in full";
  return `pays ${String(p.yes)}`;
}
const odd = (p: Payout): boolean =>
  p.kind === "void" || (p.kind === "pays" && p.yes !== 0 && p.yes !== 1);
const text = <T>(f: Field<T>, label: string, read: (v: T) => string): string =>
  f.status === "known" ? read(f.value) : `${label}: unknown.`;

function edgeLines(s: ContractSpec): Line[] {
  const { event, edge } = s;
  const tie: Line =
    edge.tie.status !== "known"
      ? ["Tie: unknown.", true]
      : edge.tie.value.kind === "not_applicable"
        ? ["A tied game does not matter: settles on the combined score.", false]
        : [`If the game ends tied, YES ${pays(edge.tie.value)}.`, odd(edge.tie.value)];
  const ot: Line =
    event.overtimeIncluded.status !== "known"
      ? ["Overtime: unknown.", true]
      : event.overtimeIncluded.value
        ? ["Overtime counts.", false]
        : ["Overtime does not count.", true];
  const post: Line =
    edge.postponement.status !== "known"
      ? ["Postponement: unknown.", true]
      : [
          `If the game has not started by ${edge.postponement.value.deadline}, YES ${pays(edge.postponement.value.ifNotPlayed)}.`,
          odd(edge.postponement.value.ifNotPlayed),
        ];
  const cancel: Line =
    edge.cancellation.status !== "known"
      ? ["Cancellation: unknown.", true]
      : [
          `If the game is cancelled, YES ${pays(edge.cancellation.value)}.`,
          odd(edge.cancellation.value),
        ];
  const ab = edge.abandonment;
  const abandon: Line =
    ab.status !== "known"
      ? ["Abandonment: unknown.", true]
      : [
          `If the game is abandoned, ${ab.value.determinedResultStands ? "a result already decided stands; otherwise " : ""}YES ${pays(ab.value.otherwise)}.`,
          odd(ab.value.otherwise),
        ];
  return [tie, ot, post, cancel, abandon];
}

function lines(s: ContractSpec): Line[] {
  const { event, edge, settlement } = s;
  const cs = settlement.challengeSeconds;
  const challenge =
    cs.status === "known"
      ? `; a proposed result can be challenged for ${String(Math.round(cs.value / 60))} minutes`
      : "";
  return [
    [text(event.definition, "What pays", (d) => `What pays: ${d}`), false],
    [
      text(
        settlement.payoutPerContractUsd,
        "Pays per contract",
        (v) => `Pays per contract: $${String(v)}.`,
      ),
      false,
    ],
    ...edgeLines(s),
    [
      text(
        edge.venueChange,
        "If the game moves to another venue",
        (v) => `If the game moves to another venue: ${v}.`,
      ),
      false,
    ],
    [text(edge.forfeit, "Forfeit", (v) => `Forfeit: ${v}.`), false],
    [text(edge.scoreCorrection, "Score corrections", (v) => `Score corrections: ${v}.`), false],
    [text(event.resultSource, "Result source", (v) => `Result source: ${v}.`), false],
    [
      text(settlement.mechanism, "Settlement", () => `Settled by the venue's oracle${challenge}.`),
      false,
    ],
    [
      text(
        settlement.lateAfterHours,
        "Expected settlement",
        (h) => `Expected settlement: within ${String(h)} hours of kickoff.`,
      ),
      false,
    ],
  ];
}

/**
 * @param spec the spec
 * @returns the non-standard rules, then every line with the non-standard ones first
 */
export function summarize(spec: ContractSpec): { nonStandard: string[]; lines: string[] } {
  const all = lines(spec);
  const nonStandard = all.filter(([, n]) => n).map(([t]) => t);
  return { nonStandard, lines: [...nonStandard, ...all.filter(([, n]) => !n).map(([t]) => t)] };
}
