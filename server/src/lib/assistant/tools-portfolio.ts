/**
 * Task 032 — tools for the paper portfolio: positions and balances (Task
 * 022), P&L (023), exposure (024), attribution (025), risk status (026)
 * and paper orders (027). Every result is labeled paper: there is no live
 * account. Read-only.
 */

import { z } from "zod";
import { getExposure } from "../exposure/get-exposure.ts";
import { getBalances, getPositions } from "../ledger/read.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import type { AssistantTool } from "./registry.ts";
import { PAPER, periodInput, pick, pickList, plain } from "./tools-util.ts";

export const portfolioTool: AssistantTool<Record<string, never>> = {
  name: "portfolio",
  description:
    "The paper portfolio's open positions (contract, game, quantity, average cost) and account balances.",
  kind: "read",
  external: false,
  input: z.object({}).strict(),
  run: async (_i, { db, now }) => {
    const p = await getPositions(db, "paper", now);
    const b = await getBalances(db, "paper", now);
    return {
      ...PAPER,
      positions: pickList(p.positions, [
        "accountId",
        "contractId",
        "gameId",
        "teamKey",
        "quantity",
        "averageCost",
        "costBasis",
        "lotMethod",
        "status",
      ]),
      totals: plain(b.totals),
    };
  },
};

export const pnlTool: AssistantTool<{ period: "day" | "nfl_week" | "season" | "all" }> = {
  name: "pnl",
  description:
    "The paper portfolio's P&L for a period (day, NFL week, season, all): realized, unrealized and total, and whether it is final.",
  kind: "read",
  external: false,
  input: z.object({ period: periodInput }).strict(),
  run: async ({ period: p }, { db, now }) => {
    const r = await getPnl(db, "paper", p, null, now);
    return {
      ...PAPER,
      ...pick(r, ["period", "asOf", "lotMethod", "markMethod", "final", "notFinalBecause"]),
      accounts: pickList(r.accounts, [
        "accountId",
        "archived",
        "total",
        "startEquity",
        "endEquity",
      ]),
    };
  },
};

export const exposureTool: AssistantTool<Record<string, never>> = {
  name: "exposure",
  description:
    "The paper portfolio's exposure: capital, P&L by game outcome, use of each limit, concentration and alerts.",
  kind: "read",
  external: false,
  input: z.object({}).strict(),
  run: async (_i, { db, now }) => {
    const e = await getExposure(db, "paper", now);
    return {
      ...PAPER,
      capital: plain(e.capital),
      byGameOutcome: pickList(e.exposure.byGameOutcome, ["gameId", "pnl"]),
      limits: pickList(e.limits.use, ["limit", "used", "share", "status"], 15),
      concentration: plain(e.concentration),
      alerts: plain(e.alerts),
      stale: e.stale,
    };
  },
};

export const riskTool: AssistantTool<Record<string, never>> = {
  name: "risk_status",
  description:
    "The paper portfolio's risk status under the risk policy: limits and their use, warnings, breaches, drawdown and active responses.",
  kind: "read",
  external: false,
  input: z.object({}).strict(),
  run: async (_i, { db, now }) => ({
    ...PAPER,
    ...pick(await riskStatusAt(db, "paper", now), [
      "policyVersion",
      "limits",
      "warnings",
      "breaches",
      "drawdown",
      "capitalFloor",
      "responses",
    ]),
  }),
};

export const PORTFOLIO_TOOLS_LIST = [portfolioTool, pnlTool, exposureTool, riskTool] as const;
