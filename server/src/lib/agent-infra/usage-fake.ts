/** Test support for model usage records: planted markers, a provider that answers as told, and a recorder over arrays. */

import { INFERENCE_DESTINATIONS } from "../data-sources/rights-registry.ts";
import type { ModelProvider, ModelRequest } from "./provider.ts";
import type { UsageRow } from "./usage-record.ts";
import {
  createUsageRecorder,
  type UsageLogLine,
  type UsageRecorder,
  type UsageRecorderOptions,
} from "./usage-recorder.ts";

/** Each stands for text that must reach no record, log line or alert. */
export const PLANTED = {
  system: "PLANTED-system prompt",
  message: "PLANTED-user message",
  toolInput: "PLANTED-tool input",
  toolOutput: "PLANTED-tool output",
  answer: "PLANTED-answer text",
  error: "PLANTED-provider error text",
  usage: "PLANTED-text in a usage field",
  model: "PLANTED text in the model name",
  database: "PLANTED-database error text",
} as const;

/** Whether a column name says it holds something that leads to a person. */
export const namesAPerson = (column: string): boolean =>
  /user|account|e?mail|wallet|address|session|name|chat|conversation|person|customer|phone|(^|_)ip(_|$)/i.test(
    column,
  );

export const MODEL = "claude-opus-5-5";
/** A time the first price version covers. */
export const NOON = Date.parse("2026-12-24T12:00:00Z");
/** At the first price version: 0.004928 + 0.0042 + 0.00001 + 0.0005 + 0.0016 dollars. */
export const FULL_USAGE = {
  inputTokens: 1_232,
  outputTokens: 210,
  cacheReadTokens: 50,
  cacheWrite5mTokens: 100,
  cacheWrite1hTokens: 200,
};
export const FULL_COST = "0.011238000000";

export const request = (text: string = PLANTED.message): ModelRequest => ({
  system: PLANTED.system,
  messages: [{ role: "user", content: text }],
  tools: [],
  maxOutputTokens: 100,
});
export const reply = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  text: PLANTED.answer,
  toolCalls: [],
  stop: "end",
  usage: { ...FULL_USAGE },
  model: MODEL,
  ...over,
});

/** Answers each call with the next entry; an entry that is a function is run and may throw. */
export function told(
  id: string,
  steps: readonly unknown[],
): ModelProvider & { readonly calls: number } {
  let calls = 0;
  return {
    id,
    destination: INFERENCE_DESTINATIONS[0],
    get calls() {
      return calls;
    },
    complete: () => {
      const step = steps[calls];
      calls += 1;
      return Promise.resolve()
        .then(() => (typeof step === "function" ? (step as () => unknown)() : step))
        .then((v) => v as never);
    },
  };
}
/** A step that fails with this value. */
export const throwing = (error: unknown) => (): never => {
  throw error;
};

export interface MemoryRecorder {
  recorder: UsageRecorder;
  rows: UsageRow[];
  logs: UsageLogLine[];
  alerts: () => number;
}
/** A recorder that keeps rows by call id, as the table does. */
export function memoryRecorder(over: Partial<UsageRecorderOptions> = {}): MemoryRecorder {
  const rows: UsageRow[] = [];
  const logs: UsageLogLine[] = [];
  let alerts = 0;
  const recorder = createUsageRecorder({
    surface: "eval",
    write: (row) => {
      if (!rows.some((r) => r.callId === row.callId)) rows.push(row);
      return Promise.resolve();
    },
    alert: () => {
      alerts += 1;
      return Promise.resolve(true);
    },
    log: (line) => logs.push(line),
    now: () => NOON,
    ...over,
  });
  return { recorder, rows, logs, alerts: () => alerts };
}
