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
import type { ModelClient } from "../research/agent/runtime.ts";
import type { ChatLoop } from "./conversation.ts";
import { assistantModel, converseOnNewLoop, operatorApprovals, toldOf } from "./new-loop.ts";
import { TOOLS } from "./tools.ts";

export const USAGE_NOTICE =
  "The model usage of this request may not have been recorded, so spending totals may read too low.";

/** The names of the tools a stored turn read; null when its record cannot be read. */
function toolsOf(sources: unknown): string[] | null {
  if (!Array.isArray(sources)) return null;
  const names = (sources as unknown[]).map((s) =>
    s !== null && typeof s === "object" ? (s as { tool?: unknown }).tool : undefined,
  );
  return names.every((n) => typeof n === "string") ? names : null;
}

export interface OperatorTurn {
  loop: ChatLoop;
  /** What the operator is told beside the answer, or null. Read it once the turn has ended. */
  notice(): string | null;
}

/** @param client the guarded Messages API client the existing loop uses too */
export function operatorTurn(db: DB, client: ModelClient): OperatorTurn {
  let lost = false;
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
  return {
    loop: ({ message, turns, historyTurns, focus, ctx }) =>
      converseOnNewLoop(
        message,
        toldOf(
          turns.map((t) => ({ ...t, tools: toolsOf(t.sources) })),
          historyTurns,
          focus,
          message,
        ),
        focus,
        TOOLS,
        ctx,
        { model, authorizeAction },
      ),
    notice: () => (lost ? USAGE_NOTICE : null),
  };
}
