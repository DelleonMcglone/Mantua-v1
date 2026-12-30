/**
 * One request to the ops assistant on the new loop (capability plan B4):
 * the model behind the rights gate, a usage record for each model call,
 * and this request's own approvals. Loaded by the route only while
 * the agent switch is on.
 *
 * Made once per request, after the operator is authorized. The alert that
 * usage records are being lost is a row in the same database as the
 * records, so it cannot be raised while the database is down. `notice` is
 * the way around it: it goes back in the reply, to the operator who asked.
 */

import type { DB } from "../../db/client.ts";
import type { UsageLogLine } from "../agent-infra/usage-recorder.ts";
import { databaseUsageRecorder } from "../agent-infra/usage-store.ts";
import { logger } from "../logger.ts";
import { actionsLine } from "./actions-line.ts";
import { logWithheld } from "../agent-infra/withholding.ts";
import { founderOverridesOn } from "../data-sources/rights-registry.ts";
import { deniedSources } from "../inference-gate/gate.ts";
import type { ChatLoop } from "./conversation.ts";
import { record } from "./turn-activity.ts";
import type { StoppableClient } from "./model-provider.ts";
import {
  assistantModel,
  converseOnNewLoop,
  operatorApprovals,
  toldOf,
  TURN_TIMEOUT_MS,
} from "./new-loop.ts";
import { offeredTools } from "./tools.ts";

export const USAGE_NOTICE =
  "The model usage of this request may not have been recorded, so spending totals may read too low.";

/** The names of the tools a stored turn read; null when its record cannot be read. */
export function toolsOf(sources: unknown): string[] | null {
  if (!Array.isArray(sources)) return null;
  const names = (sources as unknown[]).map((s) =>
    s !== null && typeof s === "object" ? (s as { tool?: unknown }).tool : undefined,
  );
  return names.every((n) => typeof n === "string") ? names : null;
}

/**
 * @returns whether a stored answer was written by a model behind the rights
 *   gate on this loop. A table is Mantua's own print of the results, so it
 *   is not: it holds what the model was not given.
 */
export const wasScreened = (t: { mode: string; checks: unknown }): boolean =>
  t.mode !== "table" &&
  t.checks !== null &&
  typeof t.checks === "object" &&
  Array.isArray((t.checks as { withheld?: unknown }).withheld);

/**
 * @returns whether a stored answer may be sent to the model again today. One
 *   written while a source was open (D-205) holds that source's data, so it is
 *   kept back once the source is closed again: each tool the turn read must be
 *   cleared now, or have been withheld then.
 */
export function screenedNow(
  t: { mode: string; checks: unknown; sources: unknown },
  deniedFor: (tool: string, destination: string) => readonly string[] = deniedSources,
  overridesOn: boolean = founderOverridesOn(),
): boolean {
  if (!wasScreened(t)) return false;
  // Any answer of that time may restate another, whatever it read itself.
  if ((t.checks as { founderOverrides?: unknown }).founderOverrides === true && !overridesOn)
    return false;
  const tools = toolsOf(t.sources);
  if (tools === null) return false;
  const withheld = new Set(
    (t.checks as { withheld: unknown[] }).withheld.map((w) =>
      w !== null && typeof w === "object" ? (w as { tool?: unknown }).tool : undefined,
    ),
  );
  return tools.every((n) => deniedFor(n, "anthropic").length === 0 || withheld.has(n));
}

export interface OperatorTurn {
  loop: ChatLoop;
  /** What the operator is told beside the answer, or null. Read it once the turn has ended. */
  notice(): string | null;
  /** The same, when the request failed: also what an answer that could not be kept had done. */
  failureNotice(): string | null;
}

/** @param client the guarded Messages API client the existing loop uses too */
export function operatorTurn(db: DB, client: StoppableClient): OperatorTurn {
  const started = performance.now();
  let lost = false;
  let done: string | null = null;
  const usage = databaseUsageRecorder(db, {
    surface: "ops_assistant",
    now: Date.now,
    log: (line: UsageLogLine) => {
      lost = true;
      logger.error(line, "assistant: model usage was not recorded");
    },
  });
  const model = assistantModel(client, usage);
  const authorizeAction = operatorApprovals();
  const notice = () => (lost ? USAGE_NOTICE : null);
  return {
    loop: async ({ message, turns, historyTurns, focus, ctx }) => {
      const answer = await converseOnNewLoop(
        message,
        toldOf(
          turns.map((t) => ({
            message: t.message,
            answer: t.answer,
            tools: toolsOf(t.sources),
            screened: screenedNow(t),
          })),
          historyTurns,
          focus,
          message,
        ),
        focus,
        offeredTools(),
        ctx,
        {
          model,
          authorizeAction,
          turnTimeoutMs: TURN_TIMEOUT_MS - (performance.now() - started),
        },
      );
      done = actionsLine(answer.sources);
      logWithheld("ops_assistant", answer.checks.withheld ?? []);
      record(db, ctx.conversationId, turns.length + 1, answer, ctx.now);
      return answer;
    },
    notice,
    failureNotice: () => [done, notice()].filter((n) => n !== null).join(" ") || null,
  };
}
