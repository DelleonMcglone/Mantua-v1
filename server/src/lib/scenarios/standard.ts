/**
 * Task 019 — the standard scenario set for one opportunity. Each scenario
 * has an id, a version, a kind, whether it is LIKELY (a normal thing to
 * happen, which the robustness label is harsher about) and its overrides.
 * A scenario that cannot be built is listed as skipped, with the reason:
 * nothing is left out silently.
 *
 *  - Information: each uncertain key input resolved each way, taken from
 *    Task 015's input source (likely).
 *  - Model: the market is right; the 10th percentile of Task 015's payout
 *    distribution; the most bearish eligible model alone.
 *  - Price and liquidity: the price 1¢ (likely), 3¢ and 5¢ against us;
 *    depth halved; the spread at its recent high (likely).
 *  - Cost: slippage at the high end of Task 016's measured error
 *    (likely); the next announced fee schedule.
 *  - Contract: a tie, a postponement, a void.
 */

import type { EvResult } from "../ev/evaluate.ts";
import type { ScenarioContext } from "./apply.ts";
import type { Scenario } from "./engine.ts";

export type Kind = "information" | "model" | "price" | "cost" | "contract";
export interface StandardScenario extends Scenario {
  kind: Kind;
  likely: boolean;
  note: string;
}
export interface StandardExtras {
  /** The contract's widest spread in Task 017's recent history, or null when not measured. */
  spreadHigh: number | null;
  /** Task 016's mean absolute cost error for this book's liquidity level, in cents; null when not measured. */
  slippageHighCents: number | null;
  /** Uncertain players from Task 015's input source: team and name, QB or not. */
  uncertainPlayers: readonly { team: string; player: string; qb: boolean }[];
  /** The most bearish eligible model's P(home) (Task 009), or null when no model is eligible. */
  bearishModelPHome: number | null;
}
export const PRICE_MOVES_CENTS = [1, 3, 5] as const;
const V = 1;

/**
 * @param ctx the scenario context
 * @param base the live EV result (its sources say what is uncertain)
 * @param x measured extras; each null one skips its scenario with a reason
 */
export function standardScenarios(ctx: ScenarioContext, base: EvResult, x: StandardExtras) {
  const run: StandardScenario[] = [];
  const skipped: { id: string; kind: Kind; reason: string }[] = [];
  const add = (
    id: string,
    kind: Kind,
    likely: boolean,
    overrides: Scenario["overrides"],
    note: string,
  ) => run.push({ id, version: V, kind, likely, overrides, note });
  const usesConsensus = ctx.inputs.probability?.source === "consensus";
  // information
  if (x.uncertainPlayers.length === 0)
    skipped.push({
      id: "information",
      kind: "information",
      reason: usesConsensus
        ? "the market consensus prices player status itself: no input of this probability is uncertain"
        : "Task 015 lists no uncertain player for this probability",
    });
  else if (!ctx.info)
    skipped.push({
      id: "information",
      kind: "information",
      reason: "no information model translates a player's status",
    });
  else
    for (const p of x.uncertainPlayers)
      for (const status of ["plays", "out"] as const)
        add(
          `${p.player.toLowerCase().replace(/\W+/g, "-")}-${status}`,
          "information",
          true,
          p.qb
            ? { qb_status: { [p.team]: status } }
            : { player_status: { [`${p.team}:${p.player}`]: status } },
          `${p.player} ${status === "out" ? "is out" : "plays"}; known at inactives, kickoff − 90 min`,
        );
  // model
  if (usesConsensus)
    skipped.push({
      id: "market-is-right",
      kind: "model",
      reason: "the probability is already the market consensus",
    });
  else if (!ctx.consensus)
    skipped.push({ id: "market-is-right", kind: "model", reason: "no market consensus at as_of" });
  else
    add(
      "market-is-right",
      "model",
      false,
      { probability_source: "consensus" },
      "the payout probability is the market consensus: zero edge",
    );
  if (base.evaluable)
    add(
      "low-percentile",
      "model",
      false,
      { payout_percentile: 10 },
      "the payout probability at the 10th percentile of Task 015's distribution",
    );
  if (x.bearishModelPHome === null)
    skipped.push({
      id: "most-bearish-model",
      kind: "model",
      reason: "no model is eligible (Task 011), so there is no most bearish eligible model",
    });
  else
    add(
      "most-bearish-model",
      "model",
      false,
      { p_home_set: x.bearishModelPHome },
      "the most bearish eligible model alone (Task 009)",
    );
  // price and liquidity
  for (const c of PRICE_MOVES_CENTS)
    add(
      `price-plus-${String(c)}c`,
      "price",
      c === 1,
      { price_shift_cents: c },
      `the price moves ${String(c)}¢ against us before the fill`,
    );
  add("depth-halved", "price", false, { depth_multiplier: 0.5 }, "displayed depth falls by half");
  if (x.spreadHigh === null)
    skipped.push({
      id: "spread-at-recent-high",
      kind: "price",
      reason: "no stored spread history for this contract",
    });
  else
    add(
      "spread-at-recent-high",
      "price",
      true,
      { spread_widen_to: x.spreadHigh },
      `the spread widens to its recent high of ${String(x.spreadHigh)}`,
    );
  // cost
  if (x.slippageHighCents === null)
    skipped.push({
      id: "slippage-high",
      kind: "cost",
      reason: "Task 016's cost error is not measured for this liquidity level",
    });
  else
    add(
      "slippage-high",
      "cost",
      true,
      { price_shift_cents: x.slippageHighCents },
      `slippage at the high end of Task 016's measured error (${String(x.slippageHighCents)}¢)`,
    );
  if (ctx.nextFeesAt === null)
    skipped.push({
      id: "next-fee-schedule",
      kind: "cost",
      reason: "no later fee schedule version has been announced",
    });
  else
    add(
      "next-fee-schedule",
      "cost",
      false,
      { fee_schedule: "next" },
      "fees per the next announced schedule version",
    );
  // contract
  for (const o of ["tie", "postponed", "void"] as const)
    add(`contract-${o}`, "contract", false, { contract_outcome: o }, `the game ends as: ${o}`);
  return { run, skipped };
}
