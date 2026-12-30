/**
 * Task 032 — tools for planning a trade on one contract: the size Mantua's
 * policy recommends on the paper portfolio (Task 018), the standard
 * scenarios (019) and the stored thesis (021). Read-only.
 */

import { z } from "zod";
import type { DB } from "../../db/client.ts";
import { portfolioStateAt } from "../ledger/state-read.ts";
import { scenarioTableAt } from "../scenarios/read.ts";
import { sizePosition } from "../sizing/size-read.ts";
import { latestThesis } from "../thesis/record.ts";
import type { AssistantTool } from "./registry.ts";
import { contractInput, pick, pickList, unknownContract } from "./tools-util.ts";

/** Without a state the tool returns its reason: an error result, not a size against an empty portfolio. */
const paperState = (db: DB, now: number) => portfolioStateAt(db, "paper", now);

export const sizeTool: AssistantTool<{ contractId: string; side: "yes" | "no" }> = {
  name: "size_position",
  description:
    "The size Mantua's policy recommends for a contract on the paper portfolio: contracts, dollars, share of capital, the binding limit, and net EV and maximum loss at that size.",
  kind: "read",
  external: false,
  input: z.object(contractInput).strict(),
  run: async ({ contractId, side }, { db, now }) => {
    const p = await paperState(db, now);
    if (!p.ok) return { error: p.reason };
    const s = await sizePosition(db, contractId, side, now, p.state);
    return s
      ? {
          account: "paper",
          ...pick(s, ["contracts", "dollars", "pctOfCapital", "reason", "bindingLimit", "risk"]),
        }
      : unknownContract(contractId);
  },
};

export const scenariosTool: AssistantTool<{ contractId: string }> = {
  name: "scenarios",
  description:
    "The standard scenarios for a contract (price moves, news, ties, voids): net EV per contract and the position's P&L under each.",
  kind: "read",
  external: false,
  input: z.object({ contractId: contractInput.contractId }).strict(),
  run: async ({ contractId }, { db, now }) => {
    const p = await paperState(db, now);
    if (!p.ok) return { error: p.reason };
    const t = await scenarioTableAt(db, contractId, now, p.state);
    return t
      ? {
          base: pick(t.base, [
            "recommendedContracts",
            "conservativeCapacity",
            "evaluatedAtContracts",
          ]),
          rows: pickList(t.rows, ["id", "kind", "label", "netEvPerContract", "outcome"], 20),
        }
      : unknownContract(contractId);
  },
};

export const thesisTool: AssistantTool<{ contractId: string; side: "yes" | "no" }> = {
  name: "thesis",
  description:
    "The stored investment thesis for a contract: the call, the prose, the monitoring checklist and external evidence.",
  kind: "read",
  external: true,
  input: z.object(contractInput).strict(),
  run: async ({ contractId, side }, { db }) => {
    const t = await latestThesis(db, contractId, side);
    if (!t) return { note: `no thesis is stored for ${contractId}` };
    return {
      version: t.version,
      ...pick(t.thesis, ["call", "asOf", "prose", "monitoring", "externalEvidence"]),
    };
  },
};

export const PLAN_TOOLS = [sizeTool, scenariosTool, thesisTool] as const;
