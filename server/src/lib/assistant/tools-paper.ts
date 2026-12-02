/**
 * Task 032 — tools for the paper record: where results came from (Task
 * 025 attribution) and the paper orders (027). Labeled paper. Read-only.
 */

import { z } from "zod";
import { attributeAt } from "../attribution/attribute-read.ts";
import { ordersOf } from "../paper-trading/orders-read.ts";
import type { AssistantTool } from "./registry.ts";
import { PAPER, periodInput, pick } from "./tools-util.ts";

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
