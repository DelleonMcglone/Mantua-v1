/**
 * Task 029 fix F4 — test-only payout rules: the recorded Polymarket
 * moneyline specs of the fixture game (BUF home, MIA away; a tie
 * resolves 50-50, overtime included), with variants whose tie or
 * overtime rule makes the payout probability differ more from the raw
 * P(home). Never imported by production code.
 */

import { input } from "../contract-spec/extract-fake.ts";
import { known } from "../contract-spec/field.ts";
import type { ContractSpec, Payout } from "../contract-spec/model.ts";
import { extractPolymarketSpec } from "../contract-spec/polymarket-extract.ts";
import type { PayoutRule } from "./position-payout.ts";

const BILLS = extractPolymarketSpec(input("moneyline", "Bills"));
const DOLPHINS = extractPolymarketSpec(input("moneyline", "Dolphins"));

const tieRule = (s: ContractSpec, p: Payout): ContractSpec => ({
  ...s,
  edge: { ...s.edge, tie: known(p, "rules_text") },
});
const regulationOnly = (s: ContractSpec): ContractSpec => ({
  ...s,
  event: { ...s.event, overtimeIncluded: known(false, "rules_text") },
});
const rule = (spec: ContractSpec): PayoutRule => ({ spec, seasonType: "REG" });

/** Pays on the home team (BUF) / the away team (MIA): a tie pays half. */
export const HOME = rule(BILLS);
export const AWAY = rule(DOLPHINS);
/** A tie voids the contract. */
export const HOME_TIE_VOIDS = rule(tieRule(BILLS, { kind: "void", refund: "cost" }));
/** Overtime excluded and a tie pays nothing: a regulation tie (5.5%) loses. */
export const HOME_REGULATION_TIE_LOSES = rule(
  regulationOnly(tieRule(BILLS, { kind: "pays", yes: 0 })),
);
export const AWAY_REGULATION_TIE_LOSES = rule(
  regulationOnly(tieRule(DOLPHINS, { kind: "pays", yes: 0 })),
);

/**
 * A rule like `base` on any game: the spec re-keyed to its teams.
 * @param gameId the canonical game
 * @param home the home team's key
 * @param away the away team's key
 * @param team the team the contract pays on
 */
export function ruleOn(
  gameId: string,
  home: string,
  away: string,
  team: string,
  base: PayoutRule = HOME,
): PayoutRule {
  const id = base.spec.identity;
  return {
    ...base,
    spec: {
      ...base.spec,
      identity: {
        ...id,
        canonicalGameId: gameId,
        homeTeamKey: home,
        awayTeamKey: away,
        outcome: { kind: "winner", teamKey: team },
      },
    },
  };
}

/**
 * Rules for both teams of each game, keyed `gameId:team` (exposure finds them by game and team).
 * @param games each game's id and teams
 * @param base the rule to re-key
 */
export function rulesForGames(
  games: Iterable<{ gameId: string; home: string; away: string }>,
  base: PayoutRule = HOME,
): Map<string, PayoutRule> {
  const out = new Map<string, PayoutRule>();
  for (const g of games)
    for (const team of [g.home, g.away])
      out.set(`${g.gameId}:${team}`, ruleOn(g.gameId, g.home, g.away, team, base));
  return out;
}
