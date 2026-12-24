/**
 * Task 024 — the pre-trade exposure check.
 * `check_exposure(proposed_position, portfolio, as_of)` puts the proposed
 * position beside the open ones and reports:
 *
 *   - every Task 018 limit before and after the trade, and each one that
 *     would be breached (the proposed contract's "per position" limit
 *     counts what is already held of it, as Task 018's cap does);
 *   - the change in bad-week risk with correlation, and whether the
 *     weekly risk budget (when one is set) still holds;
 *   - the change in concentration and in the effective number of bets.
 *
 * It passes only when no limit would be breached and the budget holds.
 * Sizing (Task 018) scales a size down until it passes; trade quality
 * (Task 020) reads it for the portfolio-fit item. Risk limits are
 * enforced again in the execution layer: this check is one safeguard,
 * not the only one. It places no order and rebalances nothing. Pure.
 */

import type { RiskSettings } from "../sizing/settings.ts";
import { limitUsage, type Capital } from "./allocation.ts";
import { concentration } from "./concentration.ts";
import { exposureRho } from "./correlation-model.ts";
import { byGameOutcome } from "./outcomes.ts";
import { portfolioRisk, type RiskContext } from "./risk.ts";
import type { ExposurePosition } from "./types.ts";

const PER_POSITION = "maximum per position";

export interface CheckContext extends RiskContext {
  limits: RiskSettings;
  asOf: number;
}

/**
 * @param proposed the position being considered, at its proposed size and cost
 * @param portfolio the capital and the open positions of one account type
 * @param c the limits, settings, correlation model and games at as_of
 */
export function checkExposure(
  proposed: ExposurePosition,
  portfolio: { capital: Capital; positions: readonly ExposurePosition[] },
  c: CheckContext,
) {
  const before = portfolio.positions;
  const after = [...before, proposed];
  const sameContract = (p: ExposurePosition) =>
    p.venue === proposed.venue && p.contractId === proposed.contractId;
  const usage = (ps: readonly ExposurePosition[]) =>
    limitUsage(c.capitalUsd, ps, c.limits, c.asOf, c.settings.warnLevel);
  // `limitUsage` gives every position its own "per position" row. Here the proposed contract has one
  // row for all that is held and proposed of it, or an order could pass a limit the holding has used.
  const use = (ps: readonly ExposurePosition[]) => {
    const own = ps.filter(sameContract);
    const whole = { ...proposed, cost: own.reduce((t, p) => t + p.cost, 0) };
    const rows = [...ps.filter((p) => !sameContract(p)), ...(own.length > 0 ? [whole] : [])];
    return [
      ...usage(rows).filter((l) => l.limit === PER_POSITION),
      ...usage(ps).filter((l) => l.limit !== PER_POSITION),
    ];
  };
  const was = use(before);
  const seen = new Map<string, number>();
  const limits = use(after).map((a) => {
    // two accounts holding another contract give two "per position" rows of one scope, in the
    // portfolio's order both times: the n-th after is the n-th before, not the first one found
    const key = JSON.stringify([a.limit, a.scope]);
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const b = was.filter((x) => x.limit === a.limit && x.scope === a.scope).at(n);
    return {
      limit: a.limit,
      scope: a.scope,
      limitUsd: a.limitUsd,
      usedBefore: b?.usedUsd ?? 0,
      usedAfter: a.usedUsd,
      shareBefore: b?.usedShare ?? 0,
      shareAfter: a.usedShare,
      status: a.status,
    };
  });
  const touched = limits.filter((l) => l.usedAfter !== l.usedBefore);
  const conc = (ps: readonly ExposurePosition[]) => {
    const direction = new Map(
      byGameOutcome(ps).map((g) => [g.gameId, g.pnl.home >= g.pnl.away ? 1 : -1]),
    );
    return concentration(ps, exposureRho(c.model, c.games, direction));
  };
  const [riskBefore, riskAfter] = [portfolioRisk(before, c), portfolioRisk(after, c)];
  const breaches = touched.filter((l) => l.status === "breached");
  const overBudget = riskAfter.weeklyBudget !== null && !riskAfter.weeklyBudget.within;
  return {
    asOf: c.asOf,
    correlationModel: riskAfter.correlationModel,
    limits,
    /** Limits the trade would breach, with what would then be used. */
    breaches,
    /** Limits the trade would take past the warning level without breaching. */
    warnings: touched.filter((l) => l.status === "warning"),
    badWeek: {
      before: riskBefore.correlated.badWeek,
      after: riskAfter.correlated.badWeek,
      change:
        Math.round((riskAfter.correlated.badWeek - riskBefore.correlated.badWeek) * 100) / 100,
      budget: riskAfter.weeklyBudget,
      overBudget,
    },
    concentration: { before: conc(before), after: conc(after) },
    /** Capital available before the trade and after paying its cost. */
    capital: {
      availableBefore: portfolio.capital.available,
      availableAfter: Math.round((portfolio.capital.available - proposed.cost) * 100) / 100,
    },
    ok: breaches.length === 0 && !overBudget,
    /** Why it does not pass, in plain terms. */
    reasons: [
      ...breaches.map(
        (l) => `${l.limit} (${l.scope}): ${String(l.usedAfter)} of ${String(l.limitUsd)} dollars`,
      ),
      ...(overBudget && riskAfter.weeklyBudget
        ? [
            `correlated bad-week loss ${String(riskAfter.weeklyBudget.badWeekLoss)} is over the weekly budget of ${String(riskAfter.weeklyBudget.budgetUsd)} dollars`,
          ]
        : []),
    ],
  };
}
export type ExposureCheck = ReturnType<typeof checkExposure>;
