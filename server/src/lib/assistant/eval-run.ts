/**
 * Task 032 — running the evaluation set against the real model and
 * Mantua's data, read-only. {GAME}, {CONTRACT} and {TEAM} come from the
 * week's slate. The actions run as dry runs (no preview or decision is
 * stored and nothing is placed), so the evaluation writes nothing. A follow-up
 * question continues its first question's conversation.
 */

import { z } from "zod";
import type { DB } from "../../db/client.ts";
import { getMarket } from "../venue-data/read.ts";
import { scheduleGames } from "../venue-data/store-mappings.ts";
import type { ModelClient } from "../research/agent/runtime.ts";
import { scoreItem, type EvalItem, type Scored } from "./eval.ts";
import type { AssistantTool } from "./registry.ts";
import { converse, type Answer, type Focus } from "./runtime.ts";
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
      ? dry(t.name, z.object({ previewId: z.string() }).strict() as AssistantTool["input"], {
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

export interface Ran {
  item: EvalItem;
  question: string;
  answer: Pick<Answer, "mode" | "text" | "sources" | "checks">;
  score: Scored;
}

/**
 * @param db the Drizzle client (read-only)
 * @param client the model client
 * @param items the evaluation set
 * @param now unix ms
 */
export async function runEval(
  db: DB,
  client: ModelClient,
  items: readonly EvalItem[],
  now: number,
): Promise<Ran[]> {
  const fill = await slateFill(db, now);
  const sub = (q: string) =>
    q.replace(/\{(GAME|CONTRACT|TEAM)\}/g, (_m, k: string) => fill[k] ?? k);
  const convo = new Map<
    string,
    { history: { role: "user" | "assistant"; text: string }[]; focus: Focus }
  >();
  const out: Ran[] = [];
  for (const item of items) {
    const prior = item.after ? convo.get(item.after) : undefined;
    const question = sub(item.question);
    const a = await converse(
      question,
      prior?.history ?? [],
      prior?.focus ?? { gameIds: [], note: null },
      client,
      EVAL_TOOLS,
      { db, now, accountId: "eval" },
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
    convo.set(item.id, {
      history: [
        ...(prior?.history ?? []),
        { role: "user", text: question },
        { role: "assistant", text: a.text },
      ],
      focus: a.focus,
    });
    out.push({
      item,
      question,
      answer: { mode: a.mode, text: a.text, sources: a.sources, checks: a.checks },
      score: scoreItem(item, a),
    });
  }
  return out;
}
