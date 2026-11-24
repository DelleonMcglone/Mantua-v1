/**
 * Task 024 — the pre-trade exposure check as sizing and trade quality use
 * it, built from the same `PortfolioState` sizing already reads. Each
 * held position and the proposed one become exposure positions (the
 * game's teams and week from the schedule); the capital is the
 * portfolio's. The risk simulation values each position by its contract's
 * payout rules (`rules`); the allocation fields count a tie as paying
 * nothing and a void as refunding the price, the cautious reading. Pure.
 */

import type { PayoutRule } from "../scenarios/position-payout.ts";
import type { FitFor } from "../sizing/exposure-fit.ts";
import type { PortfolioState } from "../sizing/portfolio.ts";
import type { RiskSettings } from "../sizing/settings.ts";
import type { Opportunity } from "../sizing/types.ts";
import type { Facts } from "../trade-quality/types.ts";
import { checkExposure, type CheckContext, type ExposureCheck } from "./check.ts";
import type { CorrelationModel, GameMeta } from "./correlation-model.ts";
import type { ExposureSettings } from "./settings.ts";
import type { ExposurePosition } from "./types.ts";

export interface FitInputs {
  model: CorrelationModel | null;
  games: ReadonlyMap<string, GameMeta>;
  pHome: ReadonlyMap<string, number>;
  /** The payout rules of the contracts on those games, by contract id (Task 013). */
  rules: ReadonlyMap<string, PayoutRule>;
  settings: ExposureSettings;
  limits: RiskSettings;
  asOf: number;
}

function exposurePosition(
  g: GameMeta | undefined,
  p: {
    contractId: string;
    gameId: string;
    teamKey: string;
    contracts: number;
    costUsd: number;
    openedAt: number;
  },
): ExposurePosition {
  const home = g ? p.teamKey === g.home : true;
  return {
    accountId: "portfolio",
    venue: "polymarket",
    contractId: p.contractId,
    gameId: p.gameId,
    teamKey: p.teamKey,
    opponentKey: g ? (home ? g.away : g.home) : "unknown",
    paysOnHome: home,
    week: g?.week ?? p.gameId,
    kickoffMs: null,
    contractType: "moneyline",
    callType: "none",
    signal: "none",
    thesis: "none",
    settlementSource: "unknown",
    factors: null,
    contracts: p.contracts,
    cost: p.costUsd,
    exitValue: p.costUsd,
    stale: false,
    pending: false,
    tiePayout: 0,
    voidRefund: p.contracts > 0 ? p.costUsd / p.contracts : 0,
    openedAt: p.openedAt,
  };
}

/** @param f the correlation model, games, settings and limits at as_of */
export function exposureTools(f: FitInputs) {
  const ctx = (pf: PortfolioState): CheckContext => ({ ...f, capitalUsd: pf.capitalUsd() });
  const book = (pf: PortfolioState) => ({
    capital: { equity: pf.capitalUsd(), cash: pf.availableUsd(), available: pf.availableUsd() },
    positions: pf.positions().map((p) => exposurePosition(f.games.get(p.gameId), p)),
  });
  /** The check for an opportunity at a size, against a portfolio. */
  const checkAt = (o: Opportunity, pf: PortfolioState, contracts: number): ExposureCheck => {
    const price = o.at(contracts)?.price ?? o.at(o.minOrder)?.price ?? 1;
    const proposed = exposurePosition(f.games.get(o.gameId), {
      contractId: o.contractId,
      gameId: o.gameId,
      teamKey: o.teamKey,
      contracts,
      costUsd: contracts * price,
      openedAt: o.asOf,
    });
    return checkExposure(proposed, book(pf), ctx(pf));
  };
  const fitFor: FitFor = (o, pf) => (n) => checkAt(o, pf, n).ok;
  return { fitFor, checkAt };
}
export type ExposureTools = ReturnType<typeof exposureTools>;

/** The check as Task 020's facts carry it. */
export const asFact = (c: ExposureCheck): NonNullable<Facts["exposure"]> => ({
  breaches: c.reasons.filter((r) => !r.startsWith("correlated bad-week loss")),
  warnings: c.warnings.map((w) => `${w.limit} (${w.scope})`),
  overBudget: c.badWeek.overBudget,
  correlationModel: c.correlationModel,
});
