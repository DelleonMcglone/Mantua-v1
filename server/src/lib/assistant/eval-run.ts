/**
 * Task 032 — running the evaluation set against the real model and
 * Mantua's data, read-only. {GAME}, {CONTRACT} and {TEAM} come from the
 * week's slate. The actions run as dry runs (no preview or decision is
 * stored and nothing is placed), so the evaluation writes nothing to the
 * database. A follow-up question continues its first question's
 * conversation, read from that question's stored result.
 */

import { z } from "zod";
import type { DB } from "../../db/client.ts";
import { getMarket } from "../venue-data/read.ts";
import { scheduleGames } from "../venue-data/store-mappings.ts";
import type { ModelClient } from "../research/agent/runtime.ts";
import { scoreItem, type EvalItem } from "./eval.ts";
import type { EvalMeta, EvalRecord } from "./eval-store.ts";
import type { AssistantTool } from "./registry.ts";
import { converse, type Answer } from "./runtime.ts";
import { TOOLS } from "./tools.ts";

const dry = (name: string, input: AssistantTool["input"], data: object): AssistantTool => ({
  name,
  description: TOOLS.find((t) => t.name === name)?.description ?? name,
  kind: "action",
  external: false,
  input,
  run: () => Promise.resolve({ dryRun: true, account: "paper", ...data }),
});

/** The tools with both actions replaced by dry runs. */
export const EVAL_TOOLS: readonly AssistantTool[] = TOOLS.map((t) =>
  t.name === "create_preview"
    ? dry(t.name, t.input, {
        id: "pv-eval",
        note: "evaluation: no preview was stored",
        confirmIn: "/ops/preview?id=pv-eval",
      })
    : t.name === "start_paper_order"
      ? dry(t.name, z.object({ previewId: z.string() }).strict(), {
          confirmIn: "/ops/preview?id=pv-eval",
          note: "Open the preview to confirm the paper order; it is not placed until you confirm there.",
        })
      : t.name === "open_decision" || t.name === "decision_step"
        ? dry(t.name, t.input, {
            decisionId: "D-eval",
            note: "evaluation: no decision or step was stored",
            openIn: "/ops/flow?d=D-eval",
          })
        : t,
);

/** @returns the placeholders filled from the week's slate */
export async function slateFill(db: DB, now: number): Promise<Record<string, string>> {
  const games = await scheduleGames(db, { from: now, to: now + 7 * 86_400_000 });
  for (const g of games) {
    const c = (await getMarket(db, g.gameId, now)).contracts.find(
      (x) => x.mapping.status === "mapped",
    );
    if (c)
      return {
        GAME: g.gameId,
        CONTRACT: c.contract.contractId,
        TEAM: g.homeTeamKey.replace(/^nfl:/, ""),
      };
  }
  const g = games.at(0);
  return {
    GAME: g?.gameId ?? "no game this week",
    CONTRACT: "no contract this week",
    TEAM: g?.homeTeamKey.replace(/^nfl:/, "") ?? "KC",
  };
}

/** @returns the question with its placeholders filled */
export const substitute = (q: string, fill: Readonly<Record<string, string>>) =>
  q.replace(/\{(GAME|CONTRACT|TEAM)\}/g, (_m, k: string) => fill[k] ?? k);

/**
 * One question, on its own: the answer is reduced to what the report and a
 * follow-up need (tool names, not tool results), so nothing a question
 * reads outlives it.
 * @param db the Drizzle client (read-only)
 * @param client the model client
 * @param item the question
 * @param meta the run's time and placeholders
 * @param prior the result a follow-up continues, if any
 * @param trace told each tool call as it starts
 * @param answer the loop that answers: the existing one unless told otherwise
 */
export async function runQuestion(
  db: DB,
  client: ModelClient,
  item: EvalItem,
  meta: Pick<EvalMeta, "now" | "fill">,
  prior: Pick<EvalRecord, "history" | "focus"> | null,
  trace?: (line: string) => void,
  answer: typeof converse = converse,
): Promise<EvalRecord> {
  const question = substitute(item.question, meta.fill);
  const history = prior?.history ?? [];
  const a = await answer(
    question,
    history,
    prior?.focus ?? { gameIds: [], note: null },
    client,
    EVAL_TOOLS,
    { db, now: meta.now, accountId: "eval", ...(trace ? { trace } : {}) },
  ).catch(
    (e: unknown): Answer => ({
      mode: "error",
      text: e instanceof Error ? e.message : String(e),
      sources: [],
      checks: { faithfulness: null, rules: [] },
      focus: { gameIds: [], note: null },
      model: "",
      promptVersion: "",
    }),
  );
  return {
    id: item.id,
    category: item.category,
    question,
    mode: a.mode,
    text: a.text,
    tools: a.sources.map((s) => s.tool),
    score: scoreItem(item, a),
    rewriteReasons: a.checks.rewriteReasons ?? [],
    history: [...history, { role: "user", text: question }, { role: "assistant", text: a.text }],
    focus: a.focus,
    finishedAt: new Date().toISOString(),
  };
}

/** The result recorded for a question whose run failed outside the assistant (a crash, a timeout). */
export function failedRecord(item: EvalItem, question: string, why: string): EvalRecord {
  const text = `evaluation run failed: ${why}`;
  return {
    id: item.id,
    category: item.category,
    question,
    mode: "error",
    text,
    tools: [],
    score: scoreItem(item, { mode: "error", text, sources: [] }),
    history: [],
    focus: { gameIds: [], note: null },
    finishedAt: new Date().toISOString(),
  };
}
