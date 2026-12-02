/**
 * Task 013 — what a contract should pay, from the spec and the official
 * game result. A winner contract pays on the team's win, a spread on the
 * margin, a total on the combined score; a tie, a cancellation or a game
 * not played by the deadline pays what the spec says. When the result or
 * the needed rule is not known, there is no prediction, and the reason is
 * given. Pure.
 */

import type { ContractSpec, Payout } from "./model.ts";

export interface GameResult {
  status: "final" | "cancelled" | "not_played" | "unknown";
  homeScore: number | null;
  awayScore: number | null;
  /** Whether the game went to overtime; null when the source does not say. */
  overtime: boolean | null;
}

export type Prediction =
  | { payout: number | "void"; reason: string }
  | { payout: null; reason: string };

const fromPayout = (p: Payout, why: string): Prediction =>
  p.kind === "pays"
    ? { payout: p.yes, reason: why }
    : p.kind === "void"
      ? { payout: "void", reason: why }
      : { payout: null, reason: `${why}: not applicable` };

/**
 * @param spec the spec in force at settlement
 * @param r the official result
 */
export function predictedPayout(spec: ContractSpec, r: GameResult): Prediction {
  const { edge, identity } = spec;
  if (r.status === "cancelled")
    return edge.cancellation.status === "known"
      ? fromPayout(edge.cancellation.value, "cancelled")
      : { payout: null, reason: "cancellation rule unknown" };
  if (r.status === "not_played")
    return edge.postponement.status === "known"
      ? fromPayout(edge.postponement.value.ifNotPlayed, "not played by the deadline")
      : { payout: null, reason: "postponement rule unknown" };
  if (r.status !== "final" || r.homeScore === null || r.awayScore === null)
    return { payout: null, reason: "no official result yet" };
  const ot = spec.event.overtimeIncluded;
  const otCounts = ot.status === "known" && ot.value;
  // The overtime rule matters only when the game went to overtime.
  if (r.overtime !== false && !otCounts) {
    return {
      payout: null,
      reason: "the game may have gone to overtime and the overtime rule is unknown or excludes it",
    };
  }
  const o = identity.outcome;
  if (!o) return { payout: null, reason: "contract not mapped to an outcome" };
  if (o.kind === "total") {
    const over = r.homeScore + r.awayScore >= o.threshold;
    return {
      payout: over === (o.yes === "over") ? 1 : 0,
      reason: `combined ${String(r.homeScore + r.awayScore)}`,
    };
  }
  const home = o.teamKey === identity.homeTeamKey;
  const margin = home ? r.homeScore - r.awayScore : r.awayScore - r.homeScore;
  if (o.kind === "spread") {
    const covered = margin >= o.minMargin;
    return { payout: covered === (o.yes === "cover") ? 1 : 0, reason: `margin ${String(margin)}` };
  }
  if (margin === 0)
    return edge.tie.status === "known"
      ? fromPayout(edge.tie.value, "tie")
      : { payout: null, reason: "tie rule unknown" };
  return { payout: margin > 0 ? 1 : 0, reason: margin > 0 ? "team won" : "team lost" };
}
