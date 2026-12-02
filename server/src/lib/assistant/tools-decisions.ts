/**
 * Task 033 — the assistant's side of the connected flow: it reads and
 * advances the same decisions the flow page does, so a decision started in
 * the UI can be continued in chat and the other way round. Opening one on
 * a game and contract that already has an open decision resumes it; a
 * step it runs is recorded on the decision's timeline as the chat's.
 */

import { z } from "zod";
import { nextStep, statusOf } from "../decisions/state.ts";
import { RUNNABLE, runStep } from "../decisions/steps.ts";
import { getDecision, openDecision, recentDecisions, stepsOf } from "../decisions/store.ts";
import { windowStart } from "../decisions/timing.ts";
import { decisionView } from "../decisions/view.ts";
import type { AssistantTool } from "./registry.ts";
import { PAPER, contractInput } from "./tools-util.ts";

const gameId = z.string().regex(/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/);
const decisionId = z.string().regex(/^D-[0-9a-f-]{36}$/);
const openIn = (id: string) => `/ops/flow?d=${id}`;

export const decisionsTool: AssistantTool<{ decisionId: string | null }> = {
  name: "decisions",
  description:
    "The user's decisions in the connected flow: with a decision id, its timeline, latest step of each kind, next step, previews, paper orders and position; without one, the decisions of the last week with their status and next step.",
  kind: "read",
  external: false,
  input: z.object({ decisionId: decisionId.nullable().default(null) }).strict(),
  run: async ({ decisionId: id }, { db, now }) => {
    if (id) {
      const v = await decisionView(db, id, now);
      return v ? { ...v, openIn: openIn(id) } : { error: `no decision ${id}` };
    }
    const list = [];
    for (const d of await recentDecisions(db, windowStart(now, 168))) {
      const steps = await stepsOf(db, d.id);
      list.push({
        id: d.id,
        gameId: d.gameId,
        contractId: d.contractId,
        status: statusOf(steps),
        next: nextStep(steps),
        last: steps.at(-1)?.summary ?? null,
        openIn: openIn(d.id),
      });
    }
    return { ...PAPER, decisions: list };
  },
};

export const openDecisionTool: AssistantTool<{
  gameId: string;
  contractId: string | null;
  side: "yes" | "no" | null;
}> = {
  name: "open_decision",
  description:
    "Start a decision on a game (and a contract and side when known), or resume the open one on the same game and contract; returns its timeline, next step and a link to the flow page.",
  kind: "action",
  external: false,
  input: z
    .object({
      gameId,
      contractId: contractInput.contractId.nullable().default(null),
      side: z.enum(["yes", "no"]).nullable().default(null),
    })
    .strict(),
  run: async (i, { db, now, conversationId }) => {
    const o = await openDecision(
      db,
      { ...i, origin: "chat", conversationId: conversationId ?? null },
      now,
    );
    const v = await decisionView(db, o.decision.id, now);
    return { resumed: o.resumed, ...v, openIn: openIn(o.decision.id) };
  },
};

export const decisionStepTool: AssistantTool<{
  decisionId: string;
  kind: (typeof RUNNABLE)[number];
  contractId: string | null;
}> = {
  name: "decision_step",
  description:
    "Run one step of a decision (findings, comparison, call, thesis, scenarios, size or preview) through the same module the flow page uses, and record it on the decision's timeline; returns the module's result exactly.",
  kind: "action",
  external: true,
  input: z
    .object({
      decisionId,
      kind: z.enum(RUNNABLE),
      contractId: contractInput.contractId.nullable().default(null),
    })
    .strict(),
  run: async ({ decisionId: id, kind, contractId }, { db, now, accountId }) => {
    const d = await getDecision(db, id);
    if (!d) return { error: `no decision ${id}` };
    const r = await runStep(db, d, kind, contractId, { now, actor: "chat", accountId });
    return r.ok
      ? { decisionId: id, step: kind, result: r.result, openIn: openIn(id) }
      : { decisionId: id, step: kind, refused: r.reason };
  },
};

export const DECISION_TOOLS = [decisionsTool, openDecisionTool, decisionStepTool] as const;
