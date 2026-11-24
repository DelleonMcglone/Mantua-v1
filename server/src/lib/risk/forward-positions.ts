/**
 * Task 026 — the forward simulation's open positions: what was paid, the
 * contracts held, and the probability each pays $1, taken as what one
 * contract is expected to return under its own rules: Task 013's payout
 * probability for the held contract (its side, tie, overtime and void
 * rules) at the game's consensus, a void refunding the price. With no
 * spec or no consensus it is the price paid (zero edge).
 *
 * Corrected 2026-11-23 (Task 029 finding F4-2): it was the raw consensus
 * P(home) for the team. Pure.
 */

import { ruleFor } from "../exposure/risk.ts";
import type { ExposurePosition } from "../exposure/types.ts";
import { meanPayout, payoutRegions, type PayoutRule } from "../scenarios/position-payout.ts";

/** @param ex Task 024's open positions, the games' P(home | decided) and the held contracts' rules */
export function forwardPositions(ex: {
  positions: readonly ExposurePosition[];
  pHome: ReadonlyMap<string, number>;
  rules: ReadonlyMap<string, PayoutRule>;
}) {
  return ex.positions
    .filter((p) => !p.pending && p.contracts > 0)
    .map((p) => {
      const price = p.cost / p.contracts;
      const pHome = ex.pHome.get(p.gameId) ?? null;
      const r = payoutRegions(ruleFor(ex.rules, p), pHome, price, p.paysOnHome);
      return { stake: p.cost, contracts: p.contracts, p: meanPayout(r, price) };
    });
}
