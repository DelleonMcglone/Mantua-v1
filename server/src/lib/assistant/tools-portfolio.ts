/**
 * Task 032 — tools for the paper portfolio: positions and balances (Task
 * 022), P&L (023), exposure (024), attribution (025), risk status (026)
 * and paper orders (027). Every result is labeled paper: there is no live
 * account. Read-only.
 *
 * Plan B2 adds two more, offered only with the owner's switch on
 * (`tools.ts`): `portfolio_change` and `portfolio_joint_risk`. Their
 * figures derive from outside sources, and a tool's result goes to a model
 * provider, so each asks the rights registry first: while any source in
 * its provenance entry is not cleared for that use, nothing is read and
 * the answer says so. That does not depend on the inference gate's mode.
 */

import { z } from "zod";
import type { DB } from "../../db/client.ts";
import { getExposure } from "../exposure/get-exposure.ts";
import {
  INFERENCE_DESTINATIONS,
  type InferenceDestination,
} from "../data-sources/rights-registry.ts";
import { deniedSources } from "../inference-gate/gate.ts";
import { getBalances, getPositions } from "../ledger/read.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import {
  paperChangeReport,
  type AvailableReport,
  type ChangeReport,
} from "../portfolio-intel/change-report.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import type { AssistantTool, ToolContext } from "./registry.ts";
import { iso, PAPER, periodInput, pick, pickList, plain } from "./tools-util.ts";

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

/** The most contracts one question may add, and the most it may take off: each is read one at a time. */
const MAX_CHANGES = 5;
const id = z.string().min(1).max(128);
const changeInput = z
  .object({
    add: z
      .array(
        z
          .object({
            contractId: id,
            side: z.enum(["yes", "no"]).default("yes"),
            contracts: z.number().int().min(1).max(100_000),
          })
          .strict(),
      )
      .max(MAX_CHANGES)
      .default([]),
    reduce: z
      .array(
        z
          .object({
            accountId: z.string().min(1).max(64),
            contractId: id,
            contracts: z.number().positive().max(100_000),
          })
          .strict(),
      )
      .max(MAX_CHANGES)
      .default([]),
  })
  .strict()
  .refine((c) => c.add.length > 0 || c.reduce.length > 0, "nothing to add or take off");
type ChangeInput = z.infer<typeof changeInput>;

/** An answer without figures, or the report shaped by `f`. */
const shaped = (r: ChangeReport, f: (a: AvailableReport) => Record<string, unknown>) =>
  r.status === "unavailable"
    ? { ...PAPER, error: `unavailable: ${r.reason}` }
    : {
        ...PAPER,
        asOf: iso(r.asOf),
        accounts: r.accounts,
        ledger: r.ledger,
        responses: r.responses,
        notes: r.notes,
        ...f(r),
      };

/** What the tool answers once its sources are cleared: the report, proposed beside current and no action. */
export const readChange = async (db: DB, c: ChangeInput) =>
  shaped(
    await paperChangeReport(db, {
      add: c.add,
      reduce: c.reduce.map((x) => ({
        positionId: `${x.accountId}:${x.contractId}`,
        contracts: x.contracts,
      })),
    }),
    (a) => ({ change: a.change, figures: a.rows, tradeoffs: a.tradeoffs }),
  );

/** The same for the portfolio as it is. */
export const readJointRisk = async (db: DB) =>
  shaped(await paperChangeReport(db, { add: [], reduce: [] }), (a) => ({
    figures: a.rows.map(({ key, label, unit, current }) => ({ key, label, unit, value: current })),
  }));

/**
 * Runs `read` only when every source of the tool may go to every provider:
 * one source not cleared, for one of them, is enough to read nothing.
 */
export async function ifCleared(
  tool: string,
  read: () => Promise<unknown>,
  deniedFor: (tool: string, d: InferenceDestination) => readonly string[] = deniedSources,
  ctx?: Pick<ToolContext, "viewsOnly">,
): Promise<unknown> {
  // The loop shows the result to the operator and keeps it from the model.
  if (ctx?.viewsOnly === true) return read();
  const denied = [...new Set(INFERENCE_DESTINATIONS.flatMap((d) => deniedFor(tool, d)))];
  if (denied.length === 0) return read();
  return {
    ...PAPER,
    error: `unavailable here: these figures come from sources not cleared for use by an AI model (${denied.join(", ")}). The trade preview screen shows them.`,
    screen: "/ops/preview",
  };
}

export const portfolioChangeTool: AssistantTool<ChangeInput> = {
  name: "portfolio_change",
  description:
    "What if: the paper portfolio with some contracts added or taken off, beside the portfolio as it is and beside no action. Worst case, bad-week loss, concentration and drawdown. Analysis only.",
  kind: "read",
  external: false,
  input: changeInput,
  run: (c, ctx) => ifCleared("portfolio_change", () => readChange(ctx.db, c), deniedSources, ctx),
};

export const jointRiskTool: AssistantTool<Record<string, never>> = {
  name: "portfolio_joint_risk",
  description:
    "The paper portfolio's risk across all its games together: worst case, bad-week loss, average loss in a bad week, concentration, and the ledger parts that sum to its value.",
  kind: "read",
  external: false,
  input: z.object({}).strict(),
  run: (_i, ctx) =>
    ifCleared("portfolio_joint_risk", () => readJointRisk(ctx.db), deniedSources, ctx),
};

export const PORTFOLIO_INTEL_TOOLS = [portfolioChangeTool, jointRiskTool] as const;
