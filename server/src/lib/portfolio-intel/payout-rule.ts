/**
 * R2 — a contract's stored payout rule (the Task 013 spec) as the
 * portfolio analysis uses it: what a tie pays, and whether a forecast of
 * the game can value the contract. The value itself comes only from Task
 * 013's payout functions (`gate2/payout-route-check.ts`). Pure.
 */

import type { PayoutRule } from "../scenarios/position-payout.ts";
import type { CandidateRequest } from "./request-types.ts";
import type { IntelEvent } from "./types.ts";

/**
 * What a YES contract pays on a tied game, or null when the rule cannot be
 * used: overtime is excluded or not stated, or a tie voids the contract or
 * is not covered. A playoff game cannot tie.
 */
export function tiePayoutOf(rule: PayoutRule): number | null {
  const { event, edge } = rule.spec;
  if (event.overtimeIncluded.status !== "known" || !event.overtimeIncluded.value) return null;
  if (edge.tie.status !== "known") return null;
  if (edge.tie.value.kind === "pays") return edge.tie.value.yes;
  return rule.seasonType === "POST" ? 0 : null;
}

/**
 * The rule and team a forecast of the event values a candidate by, or null
 * when the event, the contract and its stored rule do not agree. Only a
 * home side against an away side, with or without a tie, can be valued.
 * @param c the candidate
 * @param e its event
 */
export function valuedBy(
  c: CandidateRequest,
  e: IntelEvent,
): { rule: PayoutRule; teamKey: string } | null {
  const { rule, teamKey } = c;
  const side: string = c.side;
  if (!rule || teamKey === null || (side !== "yes" && side !== "no")) return null;
  const tie = tiePayoutOf(rule);
  const id = rule.spec.identity;
  const n = e.outcomes.length;
  const canTie = n === 3 && e.outcomes[1] === "tie";
  if (tie === null || id.canonicalGameId !== e.eventId || (n !== 2 && !canTie)) return null;
  // the outcome the candidate names is the one its contract pays on
  const paysOn =
    teamKey === id.homeTeamKey
      ? e.outcomes[0]
      : teamKey === id.awayTeamKey
        ? e.outcomes[n - 1]
        : null;
  if (paysOn !== c.outcome) return null;
  // the payouts the scenarios use are the rule's, and no others
  const declared = Object.entries(c.payoutBy ?? {});
  if (declared.some(([k, v]) => k !== "tie" || v !== tie)) return null;
  return canTie && declared.length === 0 ? null : { rule, teamKey };
}
