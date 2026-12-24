/**
 * Task 013 — equivalence classes across venues. Contracts on the same game
 * and the same outcome are equivalent only when YES pays the same in every
 * scenario (`scenario-payouts`) and the other payout rules match as
 * published. Contracts that share a game and outcome but differ on any of
 * these are "similar, not equivalent", with the differences named. What
 * happens when no outcome applies (`settlement.noOutcomeHandling`) is one
 * of the compared rules: contracts that treat a void or abandoned game
 * differently are not equivalent (finding AU-1). A contract with an
 * unknown or unusable payout rule can never be shown equivalent: it is
 * listed as unresolved with those fields. Pure.
 */

import { createHash } from "node:crypto";
import { completeness } from "./completeness.ts";
import type { ContractSpec } from "./model.ts";
import { comparedRules, scenarioPayouts, unusableRules } from "./scenarios.ts";

export interface EquivalenceClass {
  classId: string;
  gameId: string;
  outcome: string;
  members: { venue: string; contractId: string }[];
  payouts: Record<string, string>;
}

const signature = (s: ContractSpec) => ({ ...scenarioPayouts(s), ...comparedRules(s) });

/**
 * @param specs the specs in force (one per contract)
 * @returns classes, similar-not-equivalent pairs with their differences, and unresolved contracts
 */
export function equivalenceClasses(specs: readonly ContractSpec[]) {
  const unresolved: { contractId: string; unknown: string[] }[] = [];
  const classes = new Map<string, EquivalenceClass>();
  for (const s of specs) {
    const c = completeness(s);
    const unusable = unusableRules(s);
    if (!c.complete || unusable.length > 0) {
      unresolved.push({
        contractId: s.identity.contractId,
        unknown: [...c.missing, ...unusable, ...c.unrecognized.map((u) => `unread sentence: ${u}`)],
      });
      continue;
    }
    const gameId = s.identity.canonicalGameId ?? "unmapped";
    const outcome = JSON.stringify(s.identity.outcome);
    const sig = signature(s);
    const classId = createHash("sha256")
      .update(`${gameId}|${outcome}|${JSON.stringify(sig)}`)
      .digest("hex")
      .slice(0, 12);
    const k = classes.get(classId) ?? { classId, gameId, outcome, members: [], payouts: sig };
    k.members.push({ venue: s.identity.venue, contractId: s.identity.contractId });
    classes.set(classId, k);
  }
  const list = [...classes.values()];
  const similar: { a: string; b: string; differences: string[] }[] = [];
  list.forEach((x, i) => {
    for (const y of list.slice(i + 1)) {
      if (x.gameId !== y.gameId || x.outcome !== y.outcome) continue;
      const differences = Object.keys(x.payouts).filter((k) => x.payouts[k] !== y.payouts[k]);
      similar.push({
        a: x.members[0]?.contractId ?? "",
        b: y.members[0]?.contractId ?? "",
        differences,
      });
    }
  });
  return { classes: list, similar, unresolved };
}
