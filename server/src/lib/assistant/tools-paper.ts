/**
 * Task 032 — tools for the paper record: where results came from (Task
 * 025 attribution) and the paper orders (027). Labeled paper. Read-only.
 *
 * Plan B3 adds one, offered only with the owner's switch on (`tools.ts`):
 * `routing_rehearsal`, the stored simulated routing of a confirmed trade
 * preview. It starts none. Its figures derive from outside sources, so it
 * asks the rights registry first, as plan B2's tools do (`ifCleared`).
 */

import { z } from "zod";
import { attributeAt } from "../attribution/attribute-read.ts";
import { deniedSources } from "../inference-gate/gate.ts";
import { ordersOf } from "../paper-trading/orders-read.ts";
import type { DB } from "../../db/client.ts";
import { storedRouting } from "../preview/routing.ts";
import type { AssistantTool } from "./registry.ts";
import { ifCleared } from "./tools-portfolio.ts";
import { iso, MAX_LIST, PAPER, periodInput, pick } from "./tools-util.ts";

export const attributionTool: AssistantTool<{ period: "day" | "nfl_week" | "season" | "all" }> = {
  name: "attribution",
  description:
    "Where the paper portfolio's results came from for a period: edge, timing, luck, execution, fees and settlement, with process grades.",
  kind: "read",
  external: false,
  input: z.object({ period: periodInput }).strict(),
  run: async ({ period: p }, { db, now }) => {
    const a = await attributeAt(db, p, "paper", null, now);
    return {
      ...PAPER,
      ...pick(a, [
        "produced",
        "reason",
        "period",
        "trades",
        "attribution",
        "selection",
        "sizing",
        "callTypes",
      ]),
    };
  },
};

export const paperOrdersTool: AssistantTool<Record<string, never>> = {
  name: "paper_orders",
  description:
    "The paper orders and their states (working, filled, cancelled), with limit price and filled quantity.",
  kind: "read",
  external: false,
  input: z.object({}).strict(),
  run: async (_i, { db }) => {
    const orders = await ordersOf(db, "live_paper");
    return {
      ...PAPER,
      orders: orders
        .slice(-20)
        .map((o) =>
          pick(o.order, [
            "id",
            "accountId",
            "contractId",
            "side",
            "kind",
            "state",
            "quantity",
            "filled",
            "limitPrice",
            "previewId",
          ]),
        ),
    };
  },
};

export const PAPER_TOOLS = [attributionTool, paperOrdersTool] as const;

const SIMULATION = {
  label: "Simulation",
  note: "A simulated order at a simulated venue: not a paper order, not in the paper portfolio, no real money.",
} as const;

/** What the tool answers once its sources are cleared: the stored run as it is, or that there is none. */
export const readRehearsal = async (db: DB, previewId: string) => {
  const r = await storedRouting(db, previewId);
  if (!r) return { ...SIMULATION, error: `no trade preview ${previewId}` };
  if (!r.run)
    return {
      ...SIMULATION,
      run: null,
      reason:
        "no simulated routing was run for this preview; the operator starts one on the preview screen after confirming",
    };
  return {
    ...SIMULATION,
    run: {
      ...r.run,
      at: iso(r.run.at),
      book: { ...r.run.book, receivedAt: iso(r.run.book.receivedAt) },
      fills: r.run.fills.slice(0, MAX_LIST),
      fillCount: r.run.fills.length,
    },
  };
};

export const routingTool: AssistantTool<{ previewId: string }> = {
  name: "routing_rehearsal",
  description:
    "The stored simulated routing of a confirmed trade preview, as it was recorded: what was routed and filled in the simulation, or why nothing was. Reading only; it starts nothing.",
  kind: "read",
  external: false,
  input: z.object({ previewId: z.string().min(1).max(40) }).strict(),
  run: ({ previewId }, ctx) =>
    ifCleared("routing_rehearsal", () => readRehearsal(ctx.db, previewId), deniedSources, ctx),
};

export const EXEC_SIM_TOOLS = [routingTool] as const;
