/**
 * Task 024 — `get_exposure(account_type, as_of, group_by)` and
 * `get_portfolio_risk(account_type, as_of, correlated)` from stored
 * data. Each recalculates from the ledger and the marks as they are at
 * as_of, so the result is current whenever it is asked for. Every result
 * states paper or live, the as_of time and the correlation model
 * version. Paper and live are never read together. Read-only: nothing
 * is ordered or rebalanced.
 */

import type { DB } from "../../db/client.ts";
import type { AccountType } from "../ledger/types.ts";
import { readSettings, settingsAt } from "../sizing/settings.ts";
import { allocationBy, capitalView, limitUsage } from "./allocation.ts";
import { concentration, sharesBy } from "./concentration.ts";
import { exposureRho, INDEPENDENT, modelAt, readModels, signFlips } from "./correlation-model.ts";
import { exposureAlertsOf } from "./monitor.ts";
import { byGameOutcome, byTeam } from "./outcomes.ts";
import { exposureInputs } from "./positions-read.ts";
import { portfolioRisk, type RiskContext } from "./risk.ts";
import { exposureSettingsAt, readExposureSettings } from "./settings.ts";
import { ALLOCATION_KEYS, type AllocationKey } from "./types.ts";

async function context(db: DB, type: AccountType, asOf: number, correlated: boolean) {
  const i = await exposureInputs(db, type, asOf);
  const versions = readModels();
  const model = correlated ? modelAt(versions, asOf) : null;
  const c: RiskContext = {
    model,
    games: i.games,
    pHome: i.pHome,
    rules: i.rules,
    settings: exposureSettingsAt(readExposureSettings(), asOf),
    capitalUsd: i.capital.equity,
  };
  return { i, c, flips: model ? signFlips(versions, model.version) : [] };
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 * @param groupBy one allocation key, or null for every key
 */
export async function getExposure(
  db: DB,
  type: AccountType,
  asOf: number,
  groupBy: AllocationKey | null = null,
) {
  const { i, c, flips } = await context(db, type, asOf, true);
  const limits = settingsAt(readSettings().versions, asOf);
  const use = limits
    ? limitUsage(c.capitalUsd, i.positions, limits.settings, asOf, c.settings.warnLevel)
    : [];
  const outcomes = byGameOutcome(i.positions);
  const direction = new Map(outcomes.map((g) => [g.gameId, g.pnl.home >= g.pnl.away ? 1 : -1]));
  const risk = portfolioRisk(i.positions, c);
  return {
    accountType: type,
    asOf,
    correlationModel: c.model?.version ?? INDEPENDENT,
    /** Estimates whose sign changed from the version before. */
    correlationSignFlips: flips,
    accounts: i.accounts,
    capital: capitalView(i.capital, i.positions),
    allocation: Object.fromEntries(
      (groupBy ? [groupBy] : ALLOCATION_KEYS).map((k) => [k, allocationBy(i.positions, k)]),
    ),
    limits: { settingsVersion: limits?.version ?? null, warnLevel: c.settings.warnLevel, use },
    exposure: {
      byGameOutcome: outcomes,
      byTeam: byTeam(i.positions),
      byFactor: sharesBy(i.positions, "factor"),
      bySignal: sharesBy(i.positions, "signal"),
      byVenue: sharesBy(i.positions, "venue"),
      bySettlementSource: sharesBy(i.positions, "settlementSource"),
    },
    concentration: concentration(i.positions, exposureRho(c.model, i.games, direction)),
    weeklyBudget: risk.weeklyBudget,
    alerts: exposureAlertsOf(i.positions, use, risk, c.settings),
    stale: i.positions.filter((p) => p.stale).map((p) => p.contractId),
    unconverted: i.unconverted,
  };
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 * @param correlated false gives the independent version only
 */
export async function getPortfolioRisk(db: DB, type: AccountType, asOf: number, correlated = true) {
  const { i, c } = await context(db, type, asOf, correlated);
  return {
    accountType: type,
    asOf,
    positions: i.positions.length,
    ...portfolioRisk(i.positions, c),
  };
}
