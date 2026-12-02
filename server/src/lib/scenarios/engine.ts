/**
 * Task 019 — the scenario engine: apply a scenario's overrides to the
 * inputs at as_of (`apply.ts`), then run the existing pipeline on them —
 * Task 014's `evaluate` (which calls Tasks 013, 015 and 016), Task 017's
 * liquidity through Task 018's `opportunityOf`, and Task 018's `sizeOne`.
 * Nothing is computed here: the engine only arranges the calls and reads
 * their results. With no overrides the inputs are the live inputs, so the
 * base scenario is the live result.
 *
 * Every result is hypothetical and says so. It records the scenario id
 * and version, the base as_of and the source ids. Nothing is written to
 * any store.
 */

import type { Payout } from "../contract-spec/model.ts";
import { evaluate } from "../ev/evaluate.ts";
import { settlePnl } from "../sizing/backtest.ts";
import type { PortfolioState } from "../sizing/portfolio.ts";
import type { SettingsVersion } from "../sizing/settings.ts";
import { opportunityOf } from "../sizing/size-read.ts";
import { sizeOne } from "../sizing/size.ts";
import { applyOverrides, type ScenarioContext } from "./apply.ts";
import type { Overrides } from "./schema.ts";

export interface Scenario {
  id: string;
  version: number;
  overrides: Overrides;
}
export const BASE: Scenario = { id: "base", version: 1, overrides: {} };

/** What a contract pays under a named outcome, from its Task 013 spec; null when the spec does not say. */
function outcomePayout(ctx: ScenarioContext, outcome: NonNullable<Overrides["contract_outcome"]>) {
  const edge = ctx.inputs.spec?.spec.edge;
  if (!edge) return null;
  if (outcome === "void")
    return { voided: true, payout: 0, rule: "void: the price is refunded, fees are not" };
  const rule: Payout | null =
    outcome === "tie"
      ? edge.tie.status === "known"
        ? edge.tie.value
        : null
      : edge.postponement.status === "known"
        ? edge.postponement.value.ifNotPlayed
        : null;
  if (!rule || rule.kind === "not_applicable") return null;
  return rule.kind === "void"
    ? { voided: true, payout: 0, rule: `${outcome}: the contract voids (price refunded, fees not)` }
    : {
        voided: false,
        payout: rule.yes,
        rule: `${outcome}: pays ${String(rule.yes)} per contract`,
      };
}

/**
 * @param ctx the live inputs at as_of and what overrides may draw on
 * @param s the scenario (validated)
 * @param pf the portfolio state
 * @param v the risk settings version in force at as_of
 */
export function runScenario(
  ctx: ScenarioContext,
  s: Scenario,
  pf: PortfolioState,
  v: SettingsVersion,
) {
  const inputs = applyOverrides(ctx, s.overrides);
  const opp = opportunityOf(inputs);
  const size = sizeOne(opp, pf, v, undefined, ctx.exposureFit?.(opp, pf));
  // the EV shown is at the recommended size, or at the minimum order when nothing is recommended
  const at = Math.max(size.contracts, opp.minOrder);
  const ev = evaluate({ ...inputs, size: at });
  const e = ev.evaluable ? (ev.netEv ?? ev.ev) : null;
  const outcome = s.overrides.contract_outcome;
  const pay = outcome ? outcomePayout(ctx, outcome) : null;
  const q = opp.at(at);
  return {
    hypothetical: s.id !== BASE.id,
    scenario: { id: s.id, version: s.version, overrides: s.overrides },
    baseAsOf: ctx.inputs.asOf,
    contractId: ctx.inputs.contractId,
    side: ctx.inputs.side,
    evaluable: ev.evaluable,
    notEvaluable: ev.evaluable ? null : ev.reason,
    label: ev.label,
    payoutProbability: ev.evaluable ? ev.payout.probability : null,
    netEvPerContract: e ? e.perContract : null,
    netEvInterval: e ? ([e.interval.low, e.interval.high] as [number, number]) : null,
    evaluatedAtContracts: at,
    liquidityLabel: opp.liquidityLabel,
    conservativeCapacity: opp.conservativeCapacity,
    recommendedContracts: size.contracts,
    recommendedDollars: size.dollars,
    sizeReason: size.reason,
    bindingLimit: size.bindingLimit,
    outcome:
      outcome && pay && q
        ? {
            name: outcome,
            rule: pay.rule,
            contracts: at,
            pnlUsd: settlePnl(q, at, pay.payout, pay.voided),
          }
        : outcome
          ? {
              name: outcome,
              rule: "the contract's spec does not say what this outcome pays",
              contracts: at,
              pnlUsd: null,
            }
          : null,
    sources: {
      ...size.sources,
      costModel: inputs.costs?.id ?? null,
      informationModel: ctx.info?.id ?? null,
    },
  };
}

export type ScenarioResult = ReturnType<typeof runScenario>;
