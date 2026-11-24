/**
 * Task 029 fix F4-1/F4-2 — what one held contract pays across its game's
 * outcomes, from Task 013's `payoutProbability` for that contract (its
 * side, and its tie, overtime and void rules), never from the raw P(home).
 *
 * A game's outcomes lie on a line from 0 (the home team's best) to 1
 * (the away team's best). Measured from the paying team's end, the
 * contract pays in full on the first `full` of the line, the tie amount
 * (or voids) on the next `tie`, and nothing beyond. A home and an away
 * contract on one game therefore share the middle tie band, and a joint
 * simulation keeps both sides consistent.
 *
 * The shares are `payoutProbability`'s, before its rounding to four
 * places (`payoutExact`), so two contracts on one game line up exactly.
 *
 * Without a rule, or when `payoutProbability` refuses the contract, the
 * contract is valued at its own price (zero edge, basis "price"); callers
 * list it. Pure.
 */

import type { ContractSpec } from "../contract-spec/model.ts";
import { outcomeProbs, payoutExact, payoutProbability } from "../contract-spec/payout.ts";

/** The rules a held contract settles by: its spec in force and its game's season type. */
export interface PayoutRule {
  spec: ContractSpec;
  seasonType: "REG" | "POST";
}

export interface PayoutRegions {
  /** The share of outcomes in which one contract pays $1. */
  full: number;
  /** The share in which the game ties and the contract pays `onTie`, or voids. */
  tie: number;
  onTie: number | "void";
  /** "payout": Task 013's payout probability; "price": no usable rule, valued at its price. */
  basis: "payout" | "price";
  /** Why the basis is "price"; null otherwise. */
  reason: string | null;
}

const clamp = (x: number): number => Math.min(Math.max(x, 0), 1);
const atPrice = (price: number, reason: string): PayoutRegions => ({
  full: clamp(price),
  tie: 0,
  onTie: 0,
  basis: "price",
  reason,
});

/**
 * @param rule the held contract's rules, or null when unknown
 * @param pHome the game's two-way P(home | decided), e.g. the no-vig consensus; null when none
 * @param price what one contract cost: the fallback value when there is no usable rule
 * @param paysOnHome the side held: a spec whose outcome is the other side is not used
 */
export function payoutRegions(
  rule: PayoutRule | null,
  pHome: number | null,
  price: number,
  paysOnHome: boolean,
): PayoutRegions {
  if (!rule) return atPrice(price, "no contract spec in force");
  if (pHome === null) return atPrice(price, "no probability for the game");
  const id = rule.spec.identity;
  if (id.outcome?.kind === "winner" && (id.outcome.teamKey === id.homeTeamKey) !== paysOnHome)
    return atPrice(price, "the spec's outcome is the other side");
  const r = payoutExact(rule.spec, outcomeProbs(pHome, rule.seasonType));
  if (!r.supported) return atPrice(price, r.reason);
  const t = rule.spec.edge.tie;
  const half = t.status === "known" && t.value.kind === "pays" ? t.value.yes : 0;
  return {
    full: r.pFull,
    tie: r.pVoid > 0 ? r.pVoid : r.pHalf,
    onTie: r.pVoid > 0 ? "void" : half,
    basis: "payout",
    reason: null,
  };
}

/**
 * What one contract is expected to return, a void refunding `refund`.
 * @param r the contract's regions
 * @param refund what a void gives back per contract
 */
export const meanPayout = (r: PayoutRegions, refund: number): number =>
  r.full + r.tie * (r.onTie === "void" ? refund : r.onTie);

/**
 * What one contract pays at a point of its game's outcome line.
 * @param r the contract's regions
 * @param paysOnHome whether it pays on the home team
 * @param u the point, 0 (home's best) to 1 (away's best)
 */
export function payoffAt(r: PayoutRegions, paysOnHome: boolean, u: number) {
  const x = paysOnHome ? u : 1 - u;
  if (x < r.full) return { payout: 1, voided: false };
  if (x < r.full + r.tie)
    return r.onTie === "void" ? { payout: 0, voided: true } : { payout: r.onTie, voided: false };
  return { payout: 0, voided: false };
}

/**
 * A consensus P(home | decided) as one held contract's payout probability
 * (Task 013, rounded as `payoutProbability` gives it): for comparing with
 * that contract's prices, e.g. CLV against the closing consensus (Task 025).
 * @param rule the held contract's spec in force and its game's season type; null when none
 * @param team the team the position pays on: a spec on the other side is not used
 * @param pHome the consensus two-way P(home | decided); null when none
 * @returns the payout probability, or null when it cannot be computed
 */
export function consensusPayout(
  rule: PayoutRule | null,
  team: string,
  pHome: number | null,
): number | null {
  const o = rule?.spec.identity.outcome;
  if (!rule || pHome === null || o?.kind !== "winner" || o.teamKey !== team) return null;
  const r = payoutProbability(rule.spec, outcomeProbs(pHome, rule.seasonType));
  return r.supported ? r.expectedPayout : null;
}
