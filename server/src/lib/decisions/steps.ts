/**
 * Task 033 — running one step of a decision. Each step calls an existing
 * module through the assistant's tool layer (Task 032), so the UI and chat
 * read the same thing and the flow computes nothing of its own: findings
 * (030), the comparison (009), the call (020), the thesis (021), the
 * scenarios (019), the size (018), and a preview (028) on the decision's
 * contract with the recommended size filled in. The step is appended to
 * the decision's timeline with what it rests on and how long it took.
 */

import type { DB } from "../../db/client.ts";
import { createPreviewTool, findingsTool } from "../assistant/tools-actions.ts";
import { assessContract } from "../assistant/tools-contract.ts";
import { scenariosTool, sizeTool, thesisTool } from "../assistant/tools-plan.ts";
import { compareGame } from "../assistant/tools-slate.ts";
import type { AssistantTool } from "../assistant/registry.ts";
import { summaryOf } from "./summary.ts";
import { addStep, type Decision } from "./store.ts";
import { timed } from "./timing.ts";

export const RUNNABLE = [
  "findings",
  "comparison",
  "call",
  "thesis",
  "scenarios",
  "size",
  "preview",
] as const;
export type Runnable = (typeof RUNNABLE)[number];

const SOURCE: Record<Runnable, string> = {
  findings: "Task 030",
  comparison: "Task 009",
  call: "Task 020",
  thesis: "Task 021",
  scenarios: "Task 019",
  size: "Task 018",
  preview: "Task 028",
};

function plan(
  kind: Runnable,
  d: Decision,
  contractId: string | null,
): { tool: AssistantTool<never>; input: unknown } | string {
  if (kind === "findings")
    return { tool: findingsTool as AssistantTool<never>, input: { gameId: d.gameId } };
  if (kind === "comparison")
    return { tool: compareGame as AssistantTool<never>, input: { gameId: d.gameId } };
  if (!contractId) return "choose a contract on this game first";
  const side = d.side ?? "yes";
  if (kind === "call")
    return { tool: assessContract as AssistantTool<never>, input: { contractId, side } };
  if (kind === "thesis")
    return { tool: thesisTool as AssistantTool<never>, input: { contractId, side } };
  if (kind === "scenarios")
    return { tool: scenariosTool as AssistantTool<never>, input: { contractId } };
  if (kind === "size")
    return { tool: sizeTool as AssistantTool<never>, input: { contractId, side } };
  return {
    tool: createPreviewTool as AssistantTool<never>,
    input: { contractId, kind: "limit", limitPrice: null, size: null },
  };
}

/**
 * @param db the Drizzle client
 * @param d the decision
 * @param kind the step to run
 * @param contractId the contract (the decision's, or one chosen now on its game)
 * @param ctx the clock, the actor and the default paper account
 * @returns the step's result, exactly as the module returned it
 */
export async function runStep(
  db: DB,
  d: Decision,
  kind: Runnable,
  contractId: string | null,
  ctx: { now: number; actor: "user" | "chat"; accountId: string },
): Promise<{ ok: true; result: unknown } | { ok: false; reason: string }> {
  const p = plan(kind, d, contractId ?? d.contractId);
  if (typeof p === "string") return { ok: false, reason: p };
  const parsed = p.tool.input.parse(p.input);
  const { value: result, ms } = await timed(() =>
    p.tool
      .run(parsed, { db, now: ctx.now, accountId: ctx.accountId, decisionId: d.id })
      .catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) })),
  );
  await addStep(
    db,
    d.id,
    {
      kind: kind,
      actor: ctx.actor,
      source: SOURCE[kind],
      ref: { input: p.input, ...pickIds(result) },
      summary: summaryOf(kind, result),
      durationMs: ms,
    },
    ctx.now,
  );
  return { ok: true, result };
}

/** The ids a result carries (a preview id, a thesis version), for the timeline. */
function pickIds(r: unknown): Record<string, unknown> {
  if (!r || typeof r !== "object") return {};
  const o = r as Record<string, unknown>;
  return Object.fromEntries(
    ["id", "version", "contractId", "error"]
      .filter((k) => k in o)
      .map((k) => [k === "id" ? "previewId" : k, o[k]]),
  );
}
