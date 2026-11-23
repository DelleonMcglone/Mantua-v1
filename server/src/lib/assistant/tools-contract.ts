/**
 * Task 032 — tools for one contract: Mantua's call (Task 020), expected
 * value with its uncertainty (Tasks 014 and 015), costs (016), liquidity
 * (017), the recommended size (018), the standard scenarios (019) and the
 * stored thesis (021). Read-only; sizes use the paper portfolio.
 */

import { z } from "zod";
import { costModelFromDb } from "../costs/store.ts";
import { estimateCostsAt } from "../costs/estimate-read.ts";
import { expectedValue } from "../ev/expected-value.ts";
import { liquidityProfile } from "../liquidity/liquidity-profile.ts";
import { assessTrade } from "../trade-quality/assess-read.ts";
import type { AssistantTool } from "./registry.ts";
import { contractInput, pick, unknownContract } from "./tools-util.ts";

export const assessContract: AssistantTool<{ contractId: string; side: "yes" | "no" }> = {
  name: "assess_contract",
  description:
    "Mantua's call on a contract (Actionable, Investigate, Wait, Pass) with its reasons, what to check, the wait trigger, and when actionable the size and net EV with its interval.",
  kind: "read",
  external: false,
  input: z.object(contractInput).strict(),
  run: async ({ contractId, side }, { db, now }) => {
    const a = await assessTrade(db, contractId, side, now);
    return a
      ? pick(a.assessment, [
          "contractId",
          "side",
          "gameId",
          "call",
          "summary",
          "reasons",
          "toCheck",
          "wait",
          "actionable",
          "policy",
        ])
      : unknownContract(contractId);
  },
};

export const expectedValueTool: AssistantTool<{
  contractId: string;
  side: "yes" | "no";
  size: number;
}> = {
  name: "expected_value",
  description:
    "Expected value of buying a contract at a size: Mantua's payout probability with its low and high, the fill price, the EV interval (low, central, high, break-even), the main uncertainty driver, net EV after costs and the size the market can take.",
  kind: "read",
  external: false,
  input: z
    .object({ ...contractInput, size: z.number().int().min(1).max(100_000).default(10) })
    .strict(),
  run: async ({ contractId, side, size }, { db, now }) => {
    const r = await expectedValue(db, contractId, side, size, now, await costModelFromDb(db));
    if (!r) return unknownContract(contractId);
    if (!r.evaluable) return pick(r, ["evaluable", "label", "reason"]);
    return {
      ...pick(r, ["label", "netEv", "capacity"]),
      payout: pick(r.payout, ["probability", "low", "high"]),
      price: pick(r.price, ["averagePrice", "worstPrice", "filled"]),
      ev: pick(r.ev.interval, ["low", "central", "high", "breakEven"]),
      uncertainty: pick(r.ev.interval.uncertainty, ["intervals", "driver", "narrowing"]),
    };
  },
};

export const costsTool: AssistantTool<{ contractId: string; side: "yes" | "no"; size: number }> = {
  name: "costs",
  description:
    "The costs of a trade at a size: fee, spread, slippage and the total per contract, and what they include.",
  kind: "read",
  external: false,
  input: z
    .object({ ...contractInput, size: z.number().int().min(1).max(100_000).default(10) })
    .strict(),
  run: async ({ contractId, side, size }, { db, now }) =>
    pick(await estimateCostsAt(db, contractId, side, size, now), [
      "available",
      "reason",
      "components",
      "subtractPerContract",
      "totalPerContract",
      "includes",
      "excludes",
    ]),
};

export const liquidityTool: AssistantTool<{ contractId: string }> = {
  name: "liquidity",
  description:
    "A contract's liquidity label (deep, adequate, thin, not tradeable), its reasons, the size the book can take and when liquidity is usually best.",
  kind: "read",
  external: false,
  input: z.object({ contractId: contractInput.contractId }).strict(),
  run: async ({ contractId }, { db, now }) => {
    const l = await liquidityProfile(db, contractId, now, await costModelFromDb(db));
    return l
      ? pick(l, ["label", "reasons", "evLabel", "capacity", "timing", "notEvaluable"])
      : unknownContract(contractId);
  },
};

export const CONTRACT_TOOLS = [
  assessContract,
  expectedValueTool,
  costsTool,
  liquidityTool,
] as const;
