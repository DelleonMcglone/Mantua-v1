/**
 * Task 030 — game and slate summaries, built only from findings. The
 * model writes sentences that cite finding ids; every sentence is checked
 * against the claims it cites (names, numbers, statuses), and for
 * probability, price, hype and trading language. A summary with any
 * failing sentence is not kept: the template summary (each active
 * finding's claim, with its id, and each conflict named) is used
 * instead, so no summary is ever stored unchecked. Summaries hold no
 * number of Mantua's and are stored apart from Mantua's numbers.
 */

import type { ModelClient } from "./agent/runtime.ts";
import { extractJson, summaryOutputSchema } from "./agent/output.ts";
import { RESEARCH_MODEL, SUMMARY_PROMPT_VERSION, SUMMARY_SYSTEM } from "./agent/prompt.ts";
import type { Conflict } from "./conflicts.ts";
import { sentenceProblems } from "./faithful.ts";
import type { Finding } from "./types.ts";

export interface SummarySentence {
  text: string;
  findingIds: string[];
}
export interface Summary {
  writer: "model" | "template";
  model: string | null;
  promptVersion: string;
  sentences: SummarySentence[];
  /** Why the model's summary was not used, when it was not. */
  rejected: string[];
}

type F = Pick<Finding, "key" | "claim" | "status">;

/**
 * @param sentences proposed sentences
 * @param findings the findings in scope
 * @returns every problem, by sentence; empty when all pass
 */
export function checkSummary(
  sentences: readonly SummarySentence[],
  findings: readonly F[],
): string[] {
  const byKey = new Map(findings.filter((f) => f.status === "active").map((f) => [f.key, f.claim]));
  return sentences.flatMap((s, i) => {
    const unknown = s.findingIds.filter((id) => !byKey.has(id));
    const cited = s.findingIds.flatMap((id) => (byKey.has(id) ? [byKey.get(id) ?? ""] : []));
    return [
      ...unknown.map(
        (id) => `sentence ${String(i + 1)} cites ${id}, which is not an active finding`,
      ),
      ...sentenceProblems(s.text, cited).map((p) => `sentence ${String(i + 1)}: ${p}`),
    ];
  });
}

/** One sentence per active finding (its claim, verbatim) and one per conflict. */
export function templateSummary(
  findings: readonly F[],
  conflicts: readonly Conflict[],
): SummarySentence[] {
  const active = findings.filter((f) => f.status === "active");
  return [
    ...active.map((f) => ({ text: f.claim, findingIds: [f.key] })),
    ...conflicts.map((c) => ({
      text:
        c.status === "unresolved"
          ? "These two reports disagree, and the disagreement is unresolved."
          : "These two reports disagree; the rules prefer the official or newer report.",
      findingIds: [...c.keys],
    })),
  ];
}

/**
 * @param findings the latest version of each finding in scope
 * @param conflicts the conflicts among them
 * @param client the model client, or null to write the template summary only
 */
export async function summarize(
  findings: readonly F[],
  conflicts: readonly Conflict[],
  client: ModelClient | null,
): Promise<Summary> {
  const template = (rejected: string[]): Summary => ({
    writer: "template",
    model: null,
    promptVersion: SUMMARY_PROMPT_VERSION,
    sentences: templateSummary(findings, conflicts),
    rejected,
  });
  const active = findings.filter((f) => f.status === "active");
  if (!client || active.length === 0) return template([]);
  const input = {
    findings: active.map((f) => ({ id: f.key, claim: f.claim })),
    conflicts: conflicts.map((c) => ({ ids: c.keys, status: c.status, why: c.why })),
  };
  let text: string;
  try {
    const res = await client.create({
      model: RESEARCH_MODEL,
      max_tokens: 4_000,
      system: SUMMARY_SYSTEM,
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
      messages: [{ role: "user", content: JSON.stringify(input) }],
    });
    if (res.stop_reason !== "end_turn")
      return template([`the model stopped with ${String(res.stop_reason)}`]);
    text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
  } catch (e) {
    return template([e instanceof Error ? e.message : String(e)]);
  }
  const parsed = summaryOutputSchema.safeParse(extractJson(text));
  if (!parsed.success) return template(["the summary failed the output schema"]);
  if (parsed.data.sentences.length === 0)
    return template(["the summary is empty while findings exist"]);
  const problems = checkSummary(parsed.data.sentences, findings);
  if (problems.length > 0) return template(problems);
  return {
    writer: "model",
    model: RESEARCH_MODEL,
    promptVersion: SUMMARY_PROMPT_VERSION,
    sentences: parsed.data.sentences,
    rejected: [],
  };
}
