/**
 * B4 acceptance (plan section 8): the line on /ops/events for a turn of the
 * ops assistant on the new loop. It says how the turn ended, which tools ran
 * and what the model was not given. No figure, no question, no answer.
 */

import { waitUntil } from "@vercel/functions";
import type { DB } from "../../db/client.ts";
import { type Activity, recordActivity } from "../ops-activity.ts";
import type { Answer } from "./runtime.ts";
import { ACTION_TOOL_NAMES } from "./tools.ts";

const ENDED: Readonly<Record<Answer["mode"], string>> = {
  model: "answered, and the answer passed its check",
  regenerated: "answered after one rewrite, and the answer passed its check",
  table: "no answer passed its check, so the data was shown as a table",
  refusal: "refused",
  error: "ended in an error",
};

/** @param turn which turn of the conversation it is, from 1 */
export function turnLine(
  conversationId: string,
  turn: number,
  a: Pick<Answer, "mode" | "sources" | "checks">,
): Activity {
  const withheld = a.checks.withheld ?? [];
  const tools = [...new Set(a.sources.map((s) => s.tool))];
  const actions = tools.filter((t) => (ACTION_TOOL_NAMES as readonly string[]).includes(t));
  const sources = [...new Set(withheld.flatMap((w) => w.sources))].sort();
  return {
    about: "assistant-turn",
    key: `${conversationId} ${String(turn)}`,
    title: "Assistant turn on the agent infrastructure",
    happened: [
      `conversation ${conversationId}, turn ${String(turn)}: ${ENDED[a.mode]}`,
      tools.length > 0 ? `tools run: ${tools.join(", ")}` : "no tool was run",
    ],
    affects: [
      actions.length > 0
        ? `the paper workflow only (${actions.join(", ")}): no live order, limit or forecast`
        : "nothing: it only read",
    ],
    mantuaDid: [
      withheld.length > 0
        ? `did not send the model the results of ${withheld.map((w) => w.tool).join(", ")} (sources not cleared: ${sources.join(", ")}) and showed them to the operator`
        : "had nothing to withhold from the model",
    ],
  };
}

/** Written after the reply; a turn with no conversation (the evaluation) leaves none. */
export function record(
  db: DB,
  conversationId: string | undefined,
  turn: number,
  a: Answer,
  now: number,
): void {
  if (conversationId === undefined) return;
  waitUntil(recordActivity(db, turnLine(conversationId, turn, a), now));
}
