/**
 * Task 013 — the contract-spec view the Task 012 cross-venue view needs
 * for each winner contract of a game, at `as_of`: whether the spec in
 * force is complete and what is missing, the consensus as an expected
 * payout under that contract's own rules (`payoutProbability`, with the
 * documented tie rate since the consensus is a two-way probability), and
 * its equivalence class with the venues it may be compared with directly.
 */

import type { ContractSpecView } from "../venue-data/cross-venue.ts";
import { equivalenceClasses } from "./equivalence.ts";
import { outcomeProbs, payoutProbability } from "./payout.ts";
import type { SpecRow } from "./spec-sync.ts";

/**
 * @param rows the spec in force for each contract (absent ones are skipped)
 * @param consensusHome the consensus P(home) given a decided game, or null
 * @param seasonType REG or POST (playoff games cannot tie)
 * @returns contract id → spec view
 */
export function specViews(
  rows: readonly SpecRow[],
  consensusHome: number | null,
  seasonType: "REG" | "POST",
): Record<string, ContractSpecView> {
  const eq = equivalenceClasses(rows.map((r) => r.spec));
  const out: Record<string, ContractSpecView> = {};
  for (const r of rows) {
    const id = r.spec.identity.contractId;
    const k = eq.classes.find((c) => c.members.some((m) => m.contractId === id)) ?? null;
    const others = k
      ? [...new Set(k.members.filter((m) => m.contractId !== id).map((m) => m.venue))]
      : [];
    const similar = eq.similar.filter((s) => s.a === id || s.b === id);
    const note =
      k === null
        ? "unresolved: unknown payout rules"
        : similar.length > 0
          ? `similar, not equivalent: ${similar.flatMap((s) => s.differences).join(", ")}`
          : others.length === 0
            ? "only one venue: no direct comparison"
            : "equivalent";
    const pay =
      consensusHome === null
        ? null
        : payoutProbability(r.spec, outcomeProbs(consensusHome, seasonType));
    out[id] = {
      complete: r.complete,
      missing: r.missing,
      consensusPayout: pay?.supported ? pay.expectedPayout : null,
      equivalence: { classId: k?.classId ?? null, comparableVenues: others, note },
    };
  }
  return out;
}
