/**
 * The evaluation on the new loop (capability plan B4): the same turn an
 * operator gets, with its model calls booked to `eval` and never to the
 * operator. The evaluation's database connection is read-only, so the
 * usage records are handed to the caller to keep beside the results.
 */

import type { UsageRow } from "../agent-infra/usage-record.ts";
import { createUsageRecorder } from "../agent-infra/usage-recorder.ts";
import { assistantModel, converseOnNewLoop, operatorApprovals, toldOf } from "./new-loop.ts";
import type { converse } from "./runtime.ts";

/** One question may read a whole week of the venue; its process has its own, longer limit. */
const TOOL_TIMEOUT_MS = 600_000;

/** @returns a loop for `runQuestion`, for one question */
export const evalAnswer =
  (keep: (row: UsageRow) => void, log: (line: string) => void): typeof converse =>
  (message, history, focus, client, tools, ctx) => {
    const usage = createUsageRecorder({
      surface: "eval",
      now: Date.now,
      write: (row) => {
        keep(row);
        return Promise.resolve();
      },
      // There is no operator to tell: the log line is the sign.
      alert: () => Promise.resolve(true),
      log: (line) => {
        log(JSON.stringify(line));
      },
    });
    // A stored question holds text only, so which tools an earlier answer read is not known.
    const turns = history.flatMap((h, i) =>
      h.role === "user"
        ? [{ message: h.text, answer: history[i + 1]?.text ?? "", tools: null }]
        : [],
    );
    return converseOnNewLoop(
      message,
      toldOf(turns, turns.length, focus, message),
      focus,
      tools,
      ctx,
      {
        model: assistantModel(client, usage),
        authorizeAction: operatorApprovals(),
        toolTimeoutMs: TOOL_TIMEOUT_MS,
      },
    );
  };
