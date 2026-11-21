/**
 * Task 013 — checking a venue's settlement against the spec, and the
 * settlement history per venue. Flags: `mismatch` (paid other than the
 * spec predicts from the official result), `equal_split` (paid half each),
 * `disputed` (the oracle recorded a dispute), `late` (later than the
 * spec's settlement deadline after kickoff; judged only when that
 * deadline is known). Pure.
 */

import type { ContractSpec } from "./model.ts";
import { predictedPayout, type GameResult } from "./settlement-predict.ts";

export { predictedPayout, type GameResult } from "./settlement-predict.ts";

export interface ActualSettlement {
  /** Per contract: 1, 0 or 0.5. */
  payout: number;
  settledAt: number;
  /** The oracle's status history (Polymarket: `umaResolutionStatuses`). */
  statuses: readonly string[];
}

const HOUR = 3_600_000;

/**
 * @param spec the spec in force at settlement
 * @param result the official game result
 * @param actual what the venue paid, and when
 * @param kickoffMs the canonical kickoff
 */
export function checkSettlement(
  spec: ContractSpec,
  result: GameResult,
  actual: ActualSettlement,
  kickoffMs: number,
) {
  const predicted = predictedPayout(spec, result);
  const delayHours = Math.round(((actual.settledAt - kickoffMs) / HOUR) * 100) / 100;
  const late = spec.settlement.lateAfterHours;
  const flags: string[] = [];
  if (typeof predicted.payout === "number" && Math.abs(predicted.payout - actual.payout) > 1e-9)
    flags.push("mismatch");
  if (Math.abs(actual.payout - 0.5) < 1e-9) flags.push("equal_split");
  if (actual.statuses.some((s) => s.toLowerCase().includes("dispute"))) flags.push("disputed");
  if (late.status === "known" && delayHours > late.value) flags.push("late");
  return {
    venue: spec.identity.venue,
    contractId: spec.identity.contractId,
    predicted,
    actual,
    delayHours,
    judgedForTime: late.status === "known",
    flags,
  };
}

export type SettlementCheck = ReturnType<typeof checkSettlement>;

/**
 * @param checks settlement checks, any venues
 * @returns per venue: settled count, on-time rate where judged, mismatches, equal splits, disputes, average delay
 */
export function settlementHistory(
  checks: readonly Pick<SettlementCheck, "venue" | "delayHours" | "judgedForTime" | "flags">[],
) {
  const byVenue = new Map<
    string,
    Pick<SettlementCheck, "venue" | "delayHours" | "judgedForTime" | "flags">[]
  >();
  for (const c of checks) byVenue.set(c.venue, [...(byVenue.get(c.venue) ?? []), c]);
  return [...byVenue.entries()].map(([venue, mine]) => {
    const judged = mine.filter((c) => c.judgedForTime);
    const count = (f: string) => mine.filter((c) => c.flags.includes(f)).length;
    return {
      venue,
      settled: mine.length,
      judgedForTime: judged.length,
      onTimeRate:
        judged.length === 0
          ? null
          : Math.round(
              (judged.filter((c) => !c.flags.includes("late")).length / judged.length) * 1000,
            ) / 1000,
      mismatches: count("mismatch"),
      equalSplits: count("equal_split"),
      disputes: count("disputed"),
      avgDelayHours:
        Math.round((mine.reduce((a, c) => a + c.delayHours, 0) / mine.length) * 100) / 100,
    };
  });
}
